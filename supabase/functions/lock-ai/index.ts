// Lock AI — Unlocked SAT's AI tutor (Supabase Edge Function, Deno).
//
// The browser never sees an API key: the site calls this function, the function calls the AI.
// Setup: docs/LOCK_AI.md.
//
// Providers are tried in order until one answers (LOCK_AI_PROVIDER_ORDER, default "gemini,claude"):
//   gemini  — Google Gemini API (free tier available). Needs GEMINI_API_KEY.
//             Models tried in order: LOCK_AI_GEMINI_MODELS (each model has its own free quota).
//   claude  — Anthropic Claude API (paid, optional backup). Needs ANTHROPIC_API_KEY.
//             Models tried in order: LOCK_AI_CLAUDE_MODELS.
// A provider without a key is skipped.
//
// Reliability:
//   1. Each request retries transient errors (timeouts, 5xx) with backoff.
//   2. If a model fails before any text was sent (quota used up, overloaded, bad key…), the next model answers.
//   3. Each visitor has a daily message limit (LOCK_AI_DAILY_LIMIT), so the budget/quota cannot be drained.
//   4. Errors come back as clear codes; the site then shows the built-in explanation instead.
//
// Secrets / settings (Supabase → Edge Functions → Secrets):
//   GEMINI_API_KEY             Google AI Studio key (aistudio.google.com/apikey)
//   ANTHROPIC_API_KEY          optional paid backup (console.anthropic.com)
//   LOCK_AI_GEMINI_MODELS      default gemini-3.8-flash,gemini-3.5-flash-lite
//   LOCK_AI_CLAUDE_MODELS      default claude-opus-5-5,claude-sonnet-5-5
//   LOCK_AI_PROVIDER_ORDER     default gemini,claude
//   LOCK_AI_EFFORT             Claude only: low | medium | high (default medium)
//   LOCK_AI_DAILY_LIMIT        messages per visitor per day (default 40)
//   LOCK_AI_ALLOWED_ORIGINS    comma-separated site origins allowed to call (default: GitHub Pages + localhost)
//   LOCK_AI_MAX_RETRIES        retries per model for transient errors (default 2)
//   LOCK_AI_GEMINI_THINKING    minimal | low | medium | high | default (default low — fast first word)
//   LOCK_AI_FIRST_TOKEN_SECONDS  if a model has not started answering after this many seconds, try the next one (default 12)
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase automatically.

import { ApiError, GoogleGenAI, ThinkingLevel } from 'npm:@google/genai@3.6.1';
import Anthropic from 'npm:@anthropic-ai/sdk@1.12.0';
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';

type Mode = 'tutor' | 'hint' | 'explain';
type ChatMessage = { role: 'user' | 'assistant'; content: string };
type Body = { mode?: Mode; locale?: string; questionId?: string; studentAnswer?: string | number | null; messages?: ChatMessage[] };
type QuestionRow = {
  id: string; section: 'rw' | 'math'; skill: string; difficulty: number; passage: string | null; prompt: string;
  choices: string[] | null; answer: number | null; accept: (number | string)[] | null; explanation: string;
};
type Stop = 'end' | 'refusal' | 'max_tokens';
type Candidate = { provider: 'gemini' | 'claude'; model: string };

const env = (k: string, d = '') => Deno.env.get(k) ?? d;
const list = (k: string, d: string) => env(k, d).split(',').map((s) => s.trim()).filter(Boolean);
const EFFORT = env('LOCK_AI_EFFORT', 'medium') as 'low' | 'medium' | 'high';
const DAILY_LIMIT = Number(env('LOCK_AI_DAILY_LIMIT', '40')) || 40;
const MAX_RETRIES = Math.max(0, Number(env('LOCK_AI_MAX_RETRIES', '2')) || 0);
const ALLOWED_ORIGINS = list('LOCK_AI_ALLOWED_ORIGINS', 'https://sunnat111.github.io,http://localhost:3000');
const THINKING = env('LOCK_AI_GEMINI_THINKING', 'low').toLowerCase();
const FIRST_TOKEN_MS = (Number(env('LOCK_AI_FIRST_TOKEN_SECONDS', '12')) || 12) * 1000;
const THINKING_LEVELS: Record<string, ThinkingLevel> = { minimal: ThinkingLevel.MINIMAL, low: ThinkingLevel.LOW, medium: ThinkingLevel.MEDIUM, high: ThinkingLevel.HIGH };

const LANG: Record<string, string> = { uz: 'Uzbek (Latin script)', ru: 'Russian', en: 'English' };
const LETTERS = ['A', 'B', 'C', 'D'];

// Stable system prompt (identical on every request).
const SYSTEM = `You are Lock AI, the tutor inside Unlocked SAT, a Digital SAT preparation platform for students in Uzbekistan and Central Asia.

How you help:
- You teach for understanding. Explain the idea behind a question, the trap a wrong choice sets, and a short strategy the student can reuse.
- Be warm, encouraging and concise: usually under 150 words, never more than 300. Short paragraphs, or a numbered list for steps.
- Formatting: plain text with **bold** for key words and "- " or "1. " lists. No headings, no tables, no LaTeX: write math with plain symbols (x², √, ≤, π, fractions like 3/4).
- Reply in the language named in the request context. Keep SAT terms, quoted passage text and answer choices in English.
- Stay on SAT preparation, studying and university admissions. For anything else, say kindly that you can only help with SAT prep.
- Never ask for personal information, and if the student shares some, do not repeat it. Do not claim to know official College Board scoring rules beyond what is publicly documented; score estimates are approximate.
- Keep every reply appropriate for a school setting.
- If a question or answer key you were given looks wrong, say so honestly instead of defending it.

Modes (named in the request context):
- TUTOR: answer the student's SAT questions about strategy, topics, timing, study plans and practice.
- HINT: the student is still solving the question shown. Give one small hint that moves them forward. Do NOT reveal the correct letter, the correct choice text or the final numeric value, even if asked; say they can check their answer and then ask you to explain it.
- EXPLAIN: the student has answered. Explain why the correct answer is right, and if the student was wrong, the specific misunderstanding behind their choice. End with a one-line tip.`;

function cors(origin: string | null) {
  const allow = origin && ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0] || '*';
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Expose-Headers': 'x-lock-ai-remaining',
    Vary: 'Origin',
  };
}

const json = (status: number, body: unknown, headers: Record<string, string>) =>
  new Response(JSON.stringify(body), { status, headers: { ...headers, 'Content-Type': 'application/json' } });

function validate(b: Body): string | null {
  if (!b || typeof b !== 'object') return 'body';
  if (!['tutor', 'hint', 'explain'].includes(b.mode as string)) return 'mode';
  if (b.mode !== 'tutor' && (typeof b.questionId !== 'string' || b.questionId.length > 40)) return 'questionId';
  const m = b.messages;
  if (!Array.isArray(m) || m.length < 1 || m.length > 20) return 'messages';
  let total = 0;
  for (let i = 0; i < m.length; i++) {
    const x = m[i];
    if (!x || (x.role !== 'user' && x.role !== 'assistant') || typeof x.content !== 'string' || !x.content.trim()) return 'messages';
    if (x.content.length > 2000) return 'too_long';
    total += x.content.length;
    if (x.role !== (i % 2 === 0 ? 'user' : 'assistant')) return 'messages';
  }
  if (m[m.length - 1].role !== 'user' || total > 16000) return 'too_long';
  return null;
}

function describeQuestion(q: QuestionRow, studentAnswer: Body['studentAnswer'], mode: Mode) {
  const lines = [`Question ${q.id} — ${q.section === 'rw' ? 'Reading and Writing' : 'Math'}, skill: ${q.skill}, difficulty ${q.difficulty}/3.`];
  if (q.passage) lines.push(`Passage:\n${q.passage}`);
  lines.push(`Question: ${q.prompt}`);
  if (q.choices) {
    lines.push('Choices:\n' + q.choices.map((c, i) => `${LETTERS[i]}) ${c}`).join('\n'));
    lines.push(`Correct answer: ${LETTERS[q.answer ?? 0]}) ${q.choices[q.answer ?? 0]}`);
  } else {
    lines.push(`Student-produced response. Accepted answer(s): ${(q.accept || []).join(', ')}`);
  }
  if (q.explanation) lines.push(`Official explanation from the question author: ${q.explanation}`);
  if (mode === 'explain') {
    const sa = studentAnswer === null || studentAnswer === undefined || studentAnswer === ''
      ? 'no answer'
      : q.choices && typeof studentAnswer === 'number' ? `${LETTERS[studentAnswer]}) ${q.choices[studentAnswer]}` : String(studentAnswer);
    lines.push(`The student's answer: ${sa}`);
  }
  return lines.join('\n\n');
}

async function sha256(text: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

// ───────── Providers ─────────

function candidates(): Candidate[] {
  const out: Candidate[] = [];
  for (const p of list('LOCK_AI_PROVIDER_ORDER', 'gemini,claude')) {
    if (p === 'gemini' && env('GEMINI_API_KEY')) {
      for (const model of list('LOCK_AI_GEMINI_MODELS', 'gemini-3.8-flash,gemini-3.5-flash-lite')) out.push({ provider: 'gemini', model });
    }
    if (p === 'claude' && env('ANTHROPIC_API_KEY')) {
      for (const model of list('LOCK_AI_CLAUDE_MODELS', 'claude-opus-5-5,claude-sonnet-5-5')) out.push({ provider: 'claude', model });
    }
  }
  return out;
}

let gemini: GoogleGenAI | null = null;
let claude: Anthropic | null = null;

async function* streamGemini(model: string, system: string, messages: ChatMessage[], signal: AbortSignal): AsyncGenerator<string, Stop> {
  gemini ??= new GoogleGenAI({
    apiKey: env('GEMINI_API_KEY'),
    httpOptions: {
      ...(env('GEMINI_BASE_URL') ? { baseUrl: env('GEMINI_BASE_URL') } : {}),
      timeout: 90_000,
      retryOptions: { attempts: MAX_RETRIES + 1, initialDelay: 0.5, maxDelay: 4, httpStatusCodes: [500, 502, 503, 504] },
    },
  });
  const contents = messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
  const level = THINKING_LEVELS[THINKING];
  const request = (withThinking: boolean) =>
    gemini!.models.generateContentStream({
      model,
      contents,
      config: { systemInstruction: system, maxOutputTokens: 8192, abortSignal: signal, ...(withThinking && level ? { thinkingConfig: { thinkingLevel: level } } : {}) },
    });
  let stream;
  try {
    stream = await request(true);
  } catch (e) {
    // A model that does not accept the thinking setting: ask again without it.
    if (level && e instanceof ApiError && e.status === 400 && /thinking/i.test(e.message)) stream = await request(false);
    else throw e;
  }
  let finish: string | undefined;
  let blocked = false;
  for await (const chunk of stream) {
    if (chunk.promptFeedback?.blockReason) blocked = true;
    const text = chunk.text;
    if (text) yield text;
    finish = chunk.candidates?.[0]?.finishReason ?? finish;
  }
  if (blocked || finish === 'SAFETY' || finish === 'PROHIBITED_CONTENT' || finish === 'BLOCKLIST' || finish === 'SPII') return 'refusal';
  if (finish === 'MAX_TOKENS') return 'max_tokens';
  return 'end';
}

async function* streamClaude(model: string, system: string, messages: ChatMessage[], signal: AbortSignal): AsyncGenerator<string, Stop> {
  claude ??= new Anthropic({ apiKey: env('ANTHROPIC_API_KEY'), maxRetries: MAX_RETRIES, timeout: 90_000 });
  const s = claude.beta.messages.stream({
    model,
    max_tokens: 8000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: EFFORT },
    cache_control: { type: 'ephemeral' },
    system,
    messages,
  }, { signal });
  for await (const event of s) {
    if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') yield event.delta.text;
  }
  const final = await s.finalMessage();
  return final.stop_reason === 'refusal' ? 'refusal' : final.stop_reason === 'max_tokens' ? 'max_tokens' : 'end';
}

const describeError = (e: unknown) =>
  e instanceof ApiError ? `HTTP ${e.status}` : e instanceof Anthropic.APIError ? `HTTP ${e.status ?? '?'}` : e instanceof Error ? e.message : String(e);

// ───────── Handler ─────────

export async function handler(req: Request): Promise<Response> {
  const headers = cors(req.headers.get('origin'));
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (req.method !== 'POST') return json(405, { error: 'method' }, headers);
  const chain = candidates();
  if (!chain.length) return json(503, { error: 'not_configured' }, headers);

  let body: Body;
  try { body = await req.json(); } catch { return json(400, { error: 'body' }, headers); }
  const invalid = validate(body);
  if (invalid) return json(400, { error: invalid }, headers);
  const mode = body.mode as Mode;
  const language = LANG[body.locale || 'en'] || LANG.en;

  const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });

  // Daily limit per visitor (hashed IP).
  const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || req.headers.get('x-real-ip') || 'unknown';
  const { data: remaining, error: quotaError } = await db.rpc('ai_take_quota', { p_key: await sha256('lock-ai:' + ip), p_limit: DAILY_LIMIT });
  if (quotaError) return json(503, { error: 'unavailable' }, headers);
  if (remaining === -1) return json(429, { error: 'limit', limit: DAILY_LIMIT }, headers);

  // Question context comes from the database, never from the browser.
  let context = `Request context — mode: ${mode.toUpperCase()}; reply in ${language}.`;
  if (mode !== 'tutor') {
    const { data: q, error } = await db.from('questions')
      .select('id,section,skill,difficulty,passage,prompt,choices,answer,accept,explanation')
      .eq('id', body.questionId!).eq('status', 'published').maybeSingle();
    if (error) return json(503, { error: 'unavailable' }, headers);
    if (!q) return json(404, { error: 'question' }, headers);
    context += '\n\n' + describeQuestion(q as QuestionRow, body.studentAnswer, mode);
  }
  const system = `${SYSTEM}\n\n${context}`;
  const messages = body.messages!.map((m) => ({ role: m.role, content: m.content }));

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (o: unknown) => controller.enqueue(encoder.encode(JSON.stringify(o) + '\n'));
      // Keep-alive while a model is thinking, so no proxy closes a silent connection.
      const ping = setInterval(() => { try { send({ t: 'ping' }); } catch { /* closed */ } }, 5000);
      const t0 = Date.now();
      let firstTokenMs: number | null = null;
      let sentText = false;
      const tried: string[] = [];
      const finish = (o: unknown) => { clearInterval(ping); send(o); controller.close(); };
      for (let i = 0; i < chain.length; i++) {
        const { provider, model } = chain[i];
        tried.push(model);
        const abort = new AbortController();
        // If this model has not started answering in time, give the next model a chance.
        const timer = setTimeout(() => { if (!sentText) abort.abort(new Error('first-token timeout')); }, FIRST_TOKEN_MS);
        try {
          const gen = provider === 'gemini' ? streamGemini(model, system, messages, abort.signal) : streamClaude(model, system, messages, abort.signal);
          let r = await gen.next();
          while (!r.done) {
            if (!sentText) { sentText = true; firstTokenMs = Date.now() - t0; clearTimeout(timer); }
            send({ t: 'delta', v: r.value });
            r = await gen.next();
          }
          clearTimeout(timer);
          console.log(`lock-ai: ${model} first word ${firstTokenMs}ms, total ${Date.now() - t0}ms`);
          finish({ t: 'done', stop: r.value === 'refusal' ? 'refusal' : r.value === 'max_tokens' ? 'max_tokens' : 'end_turn', remaining, model, firstTokenMs, totalMs: Date.now() - t0, tried });
          return;
        } catch (e) {
          clearTimeout(timer);
          console.error(`lock-ai: ${provider}/${model} failed after ${Date.now() - t0}ms: ${abort.signal.aborted ? 'no answer in time' : describeError(e)}`);
          // Before any text: move on to the next model. After text: stop, or the answer would restart mid-sentence.
          if (!sentText && i + 1 < chain.length) continue;
          finish({ t: 'error', code: sentText ? 'interrupted' : 'unavailable', tried });
          return;
        }
      }
    },
  });
  return new Response(stream, {
    headers: { ...headers, 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'x-lock-ai-remaining': String(remaining) },
  });
}

if (typeof Deno !== 'undefined' && typeof Deno.serve === 'function' && !Deno.env.get('LOCK_AI_TEST')) Deno.serve(handler);
