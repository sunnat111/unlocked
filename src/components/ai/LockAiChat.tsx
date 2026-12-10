'use client';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '@/components/I18nProvider';
import { fmt } from '@/lib/i18n';
import { ageConfirmed, askLockAi, confirmAge, type AiErrorCode, type AiMessage, type AiMode } from '@/lib/lockAi';
import { AiText } from './AiText';

export function LockAiIcon({ size = 18 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" aria-hidden>
      <path d="M8 10.5V8a4 4 0 0 1 7.6-1.7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <rect x="5" y="10.5" width="12" height="10" rx="2.5" fill="currentColor" />
      <path d="M19.5 2.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z" fill="currentColor" />
    </svg>
  );
}

type Props = {
  mode: AiMode;
  questionId?: string;
  studentAnswer?: string | number | null;
  /** Sent automatically on mount (hint / explain). */
  autoPrompt?: string;
  greeting?: string;
  suggestions?: string[];
  compact?: boolean;
};

/** Shown once before the first use: Gemini's terms allow only users aged 18+. */
function AgeGate({ onOk }: { onOk: () => void }) {
  const { t } = useI18n();
  return (
    <div className="ai-age" role="group" aria-label={t.ai.ageTitle}>
      <span className="ai-badge"><LockAiIcon size={20} /></span>
      <b>{t.ai.ageTitle}</b>
      <p>{t.ai.ageBody}</p>
      <button className="btn btn-ink btn-sm" onClick={() => { confirmAge(); onOk(); }}>{t.ai.ageConfirm}</button>
    </div>
  );
}

export function LockAiChat(props: Props) {
  const [ok, setOk] = useState<boolean | null>(null);
  useEffect(() => { setOk(ageConfirmed()); }, []);
  if (ok === null) return null;
  if (!ok) return <AgeGate onOk={() => setOk(true)} />;
  return <Chat {...props} />;
}

function Chat({ mode, questionId, studentAnswer, autoPrompt, greeting, suggestions, compact }: Props) {
  const { locale, t } = useI18n();
  const a = t.ai;
  const [messages, setMessages] = useState<AiMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AiErrorCode | null>(null);
  const [remaining, setRemaining] = useState<number | null>(null);
  const abort = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const started = useRef(false);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'nearest' }); // returns a Promise in newer browsers: never return it from an effect
  }, [messages, busy]);
  useEffect(() => () => abort.current?.abort(), []);

  const send = async (text: string, history = messages) => {
    const content = text.trim();
    if (!content || busy) return;
    const base: AiMessage[] = [...history, { role: 'user', content }];
    setMessages([...base, { role: 'assistant', content: '' }]);
    setDraft('');
    setBusy(true);
    setError(null);
    abort.current = new AbortController();
    let answer = '';
    const res = await askLockAi(
      { mode, locale, questionId, studentAnswer, messages: base },
      (d) => { answer += d; setMessages([...base, { role: 'assistant', content: answer }]); },
      abort.current.signal,
    );
    setBusy(false);
    if (res.ok) {
      setRemaining(res.remaining);
    } else {
      setError(res.code);
      // Keep a partial answer if there is one; otherwise drop the empty bubble and the unanswered question.
      setMessages(answer ? [...base, { role: 'assistant', content: answer }] : history);
      if (!answer) setDraft(history.length === 0 && autoPrompt ? '' : content);
    }
  };

  useEffect(() => {
    if (autoPrompt && !started.current) { started.current = true; send(autoPrompt, []); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoPrompt]);

  const retry = () => {
    // Re-ask the last question (or the automatic prompt).
    const lastUser = [...messages].reverse().find((m) => m.role === 'user');
    if (lastUser && messages[messages.length - 1]?.role === 'assistant') {
      const idx = messages.lastIndexOf(lastUser);
      send(lastUser.content, messages.slice(0, idx));
    } else if (draft.trim()) send(draft);
    else if (autoPrompt) send(autoPrompt, []);
  };

  const visible = autoPrompt ? messages.slice(1) : messages; // hide the automatic prompt bubble
  return (
    <div className={`ai-chat${compact ? ' is-compact' : ''}`} data-busy={busy ? 'true' : 'false'}>
      <div className="ai-log" aria-live="polite">
        {greeting && messages.length === 0 && <div className="ai-msg is-ai"><AiText text={greeting} /></div>}
        {greeting && messages.length === 0 && suggestions && (
          <div className="ai-suggest">
            {suggestions.map((s) => <button key={s} className="toggle toggle-sm" onClick={() => send(s)}>{s}</button>)}
          </div>
        )}
        {visible.map((m, i) => (
          <div key={i} className={`ai-msg ${m.role === 'user' ? 'is-user' : 'is-ai'}`}>
            {m.role === 'assistant' ? (m.content ? <AiText text={m.content} /> : <span className="ai-typing" role="status"><span className="ai-dots" aria-hidden><i /><i /><i /></span><span className="ai-typing-text">{a.thinking}</span></span>) : m.content}
          </div>
        ))}
        {error && (
          <div className="ai-error" role="alert">
            <p>{a.errors[error]}</p>
            {error !== 'limit' && error !== 'refusal' && <button className="link-btn" onClick={retry}>{a.retry}</button>}
          </div>
        )}
        <div ref={endRef} />
      </div>
      <form className="ai-input" onSubmit={(e) => { e.preventDefault(); send(draft); }}>
        <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={messages.length ? a.followUp : a.placeholder} maxLength={1500} aria-label={a.placeholder} disabled={error === 'limit'} />
        <button className="ai-send" disabled={busy || !draft.trim()} aria-label={a.send}>
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden><path d="M4 12l16-8-6 16-2.5-6.5z" fill="currentColor" /></svg>
        </button>
      </form>
      <p className="ai-foot">{remaining !== null && remaining >= 0 ? fmt(a.remaining, { n: remaining }) + ' · ' : ''}{a.privacy} {a.disclaimer}</p>
    </div>
  );
}
