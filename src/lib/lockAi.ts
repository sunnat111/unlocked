'use client';
// Browser side of Lock AI. Talks only to our Supabase Edge Function (supabase/functions/lock-ai),
// which holds the Claude API key. Enabled with NEXT_PUBLIC_LOCK_AI=on after the function is deployed.
import { dbEnabled } from './supabase';

export const lockAiEnabled = dbEnabled && process.env.NEXT_PUBLIC_LOCK_AI === 'on';
/** Gemini's terms require users to be 18+. On unless NEXT_PUBLIC_LOCK_AI_AGE_GATE=off. */
export const ageGateEnabled = process.env.NEXT_PUBLIC_LOCK_AI_AGE_GATE !== 'off';
const AGE_KEY = 'unlocked.ai.adult';
export function ageConfirmed() {
  if (!ageGateEnabled) return true;
  try { return localStorage.getItem(AGE_KEY) === 'yes'; } catch { return false; }
}
export function confirmAge() {
  try { localStorage.setItem(AGE_KEY, 'yes'); } catch { /* private mode: ask again next time */ }
}

const FN_URL = process.env.NEXT_PUBLIC_LOCK_AI_URL || `${(process.env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/$/, '')}/functions/v1/lock-ai`;
const KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';

export type AiMode = 'tutor' | 'hint' | 'explain';
export type AiMessage = { role: 'user' | 'assistant'; content: string };
export type AiErrorCode = 'limit' | 'unavailable' | 'network' | 'interrupted' | 'refusal' | 'bad_request';
export type AiResult = { ok: true; remaining: number | null } | { ok: false; code: AiErrorCode };

export type AiRequest = {
  mode: AiMode;
  locale: string;
  messages: AiMessage[];
  questionId?: string;
  studentAnswer?: string | number | null;
};

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Streams an answer. Calls onDelta with each text piece. Retries once if the connection fails before any text. */
const FIRST_TEXT_TIMEOUT_MS = 60_000;

export async function askLockAi(req: AiRequest, onDelta: (text: string) => void, external?: AbortSignal): Promise<AiResult> {
  // Our own abort: the caller's signal, or no text at all after 60 seconds.
  const ctl = new AbortController();
  const signal = ctl.signal;
  const onExternal = () => ctl.abort();
  external?.addEventListener('abort', onExternal);
  let timedOut = false;
  let anyText = false;
  const timer = setTimeout(() => { if (!anyText) { timedOut = true; ctl.abort(); } }, FIRST_TEXT_TIMEOUT_MS);
  try {
    const r = await ask(req, (d) => { anyText = true; onDelta(d); }, signal);
    return timedOut && !r.ok ? { ok: false, code: 'unavailable' } : r;
  } finally {
    clearTimeout(timer);
    external?.removeEventListener('abort', onExternal);
  }
}

async function ask(req: AiRequest, onDelta: (text: string) => void, signal: AbortSignal): Promise<AiResult> {
  for (let attempt = 0; attempt < 2; attempt++) {
    let res: Response;
    try {
      res = await fetch(FN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: KEY, Authorization: `Bearer ${KEY}` },
        body: JSON.stringify(req),
        signal,
      });
    } catch {
      if (signal?.aborted) return { ok: false, code: 'interrupted' };
      if (attempt === 0) { await wait(900); continue; }
      return { ok: false, code: typeof navigator !== 'undefined' && !navigator.onLine ? 'network' : 'unavailable' };
    }
    if (!res.ok || !res.body) {
      if (res.status === 429) return { ok: false, code: 'limit' };
      if (res.status === 400) return { ok: false, code: 'bad_request' };
      if (res.status >= 500 && attempt === 0) { await wait(900); continue; }
      return { ok: false, code: 'unavailable' };
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    let gotText = false;
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          const ev = JSON.parse(line) as { t: 'delta'; v: string } | { t: 'done'; stop: string; remaining?: number } | { t: 'error'; code: AiErrorCode } | { t: 'ping' };
          if (ev.t === 'delta') { gotText = true; onDelta(ev.v); }
          else if (ev.t === 'done') return ev.stop === 'refusal' ? { ok: false, code: 'refusal' } : { ok: true, remaining: ev.remaining ?? null };
          else if (ev.t === 'error') return { ok: false, code: ev.code };
        }
      }
    } catch {
      if (signal?.aborted) return { ok: false, code: 'interrupted' };
      return { ok: false, code: gotText ? 'interrupted' : 'unavailable' };
    }
    return { ok: false, code: gotText ? 'interrupted' : 'unavailable' };
  }
  return { ok: false, code: 'unavailable' };
}
