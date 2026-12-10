// Lock AI — Unlocked SAT's AI tutor (Supabase Edge Function, Deno).
//
// The browser never sees the Claude API key: the site calls this function, the function
// calls Claude. Setup: docs/LOCK_AI.md.
//
// Reliability, in order:
//   1. The Anthropic SDK retries timeouts, 429s and 5xx/overloaded errors (LOCK_AI_MAX_RETRIES).
//   2. Server-side refusal fallback (`fallbacks: "default"`) re-runs a declined request on a fallback model.
//   3. If the main model still fails before any text was sent, the request is retried on
//      LOCK_AI_BACKUP_MODEL.
//   4. Each visitor has a daily message limit (LOCK_AI_DAILY_LIMIT), so the budget cannot be drained.
//   5. Errors come back as clear codes; the site then shows the built-in explanation instead.
//
// Secrets / settings (Supabase → Edge Functions → Secrets):
//   ANTHROPIC_API_KEY          required
//   LOCK_AI_MODEL              default claude-opus-5-5
//   LOCK_AI_BACKUP_MODEL       default claude-sonnet-5-5 ("" disables)
//   LOCK_AI_EFFORT             low | medium | high (default medium)
//   LOCK_AI_DAILY_LIMIT        messages per visitor per day (default 40)
//   LOCK_AI_ALLOWED_ORIGINS    comma-separated site origins allowed to call (default: GitHub Pages + localhost)
//   LOCK_AI_MAX_RETRIES        SDK retries per model (default 3)
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase automatically.

import Anthropic from 'npm:@anthropic-ai/sdk@1.12.0';
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';

type Mode = 'tutor' | 'hint' | 'explain';
type ChatMessage = { role: 'user' | 'assistant'; content: string };
type Body = { mode?: Mode; locale?: string; questionId?: string; studentAnswer?: string | number | null; messages?: ChatMessage[] };
type QuestionRow = {
  id: string; section: 'rw' | 'math'; skill: string; difficulty: number; passage: string | null; prompt: string;
  choices: string[] | null; answer: number | null; accept: (number | string)[] | null; explanation: string;
};

const env = (k: string, d = '') => Deno.env.get(k) ?? d;
const MODEL = env('LOCK_AI_MODEL', 'claude-opus-5-5');
const BACKUP_MODEL = env('LOCK_AI_BACKUP_MODEL', 'claude-sonnet-5-5');
const EFFORT = env('LOCK_AI_EFFORT', 'medium') as 'low' | 'medium' | 'high';
const DAILY_LIMIT = Number(env('LOCK_AI_DAILY_LIMIT', '40')) || 40;
const MAX_RETRIES = Number(env('LOCK_AI_MAX_RETRIES', '3'));
const ALLOWED_ORIGINS = env('LOCK_AI_ALLOWED_ORIGINS', 'https://sunnat111.github.io,http://localhost:3000')
  .split(',').map((s) => s.trim()).filter(Boolean);

const LANG: Record<string, string> = { uz: 'Uzbek (Latin script)', ru: 'Russian', en: 'English' };
const LETTERS = ['A', 'B', 'C', 'D'];

// Stable system prompt (identical bytes on every request, so it can be cached).
const SYSTEM = `You are Lock AI, the tutor inside Unlocked SAT, a Digital SAT preparation platform for high-school students in Uzbekistan and Central Asia.

How you help:
- You teach for understanding. Explain the idea behind a question, the trap a wrong choice sets, and a short strategy the student can reuse.
- Be warm, encouraging and concise: usually under 150 words, never more than 300. Short paragraphs, or a numbered list for steps.
- Formatting: plain text with **bold** for key words and "- " or "1. " lists. No headings, no tables, no LaTeX: write math with plain symbols (x², √, ≤, π, fractions like 3/4).
- Reply in the language named in the request context. Keep SAT terms, quoted passage text and answer choices in English.
- Stay on SAT preparation, studying and university admissions. For anything else, say kindly that you can only help with SAT prep.
- Never ask for personal information. Do not claim to know official College Board scoring rules beyond what is publicly documented; score estimates are approximate.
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

const anthropic = new Anthropic({ maxRetries: MAX_RETRIES, timeout: 90_000 });

/** Errors worth trying again on the backup model (after the SDK's own retries). */
const retryable = (e: unknown) =>
  e instanceof Anthropic.APIConnectionError || e instanceof Anthropic.RateLimitError || e instanceof Anthropic.InternalServerError;

export async function handler(req: Request): Promise<Response> {
  const headers = cors(req.headers.get('origin'));
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (req.method !== 'POST') return json(405, { error: 'method' }, headers);
  if (!Deno.env.get('ANTHROPIC_API_KEY')) return json(503, { error: 'not_configured' }, headers);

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

  const messages = body.messages!.map((m) => ({ role: m.role, content: m.content }));
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (o: unknown) => controller.enqueue(encoder.encode(JSON.stringify(o) + '\n'));
      const models = [MODEL, ...(BACKUP_MODEL && BACKUP_MODEL !== MODEL ? [BACKUP_MODEL] : [])];
      let sentText = false;
      for (let i = 0; i < models.length; i++) {
        try {
          const s = anthropic.beta.messages.stream({
            model: models[i],
            max_tokens: 8000,
            betas: ['server-side-fallback-2026-07-01'],
            fallbacks: 'default',
            output_config: { effort: EFFORT },
            cache_control: { type: 'ephemeral' },
            system: [{ type: 'text', text: SYSTEM }, { type: 'text', text: context }],
            messages,
          });
          for await (const event of s) {
            if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
              sentText = true;
              send({ t: 'delta', v: event.delta.text });
            }
          }
          const final = await s.finalMessage();
          send({ t: 'done', stop: final.stop_reason, remaining });
          controller.close();
          return;
        } catch (e) {
          console.error(`lock-ai: ${models[i]} failed`, e instanceof Error ? e.message : e);
          // Only switch models if nothing was shown yet; otherwise the answer would restart mid-sentence.
          if (!sentText && retryable(e) && i + 1 < models.length) continue;
          send({ t: 'error', code: sentText ? 'interrupted' : 'unavailable' });
          controller.close();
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
