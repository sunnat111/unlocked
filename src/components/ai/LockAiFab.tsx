'use client';
import { useEffect, useState } from 'react';
import { useI18n } from '@/components/I18nProvider';
import { lockAiEnabled } from '@/lib/lockAi';
import { LockAiChat, LockAiIcon } from './LockAiChat';

/** Floating "Lock AI" tutor: a button in the corner that opens a chat panel. */
export function LockAiFab({ inApp = false }: { inApp?: boolean }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);
  if (!lockAiEnabled || !mounted) return null;
  return (
    <div className={`ai-fab-wrap${inApp ? ' in-app' : ''}`}>
      <section className={`ai-panel${open ? ' is-open' : ''}`} role="dialog" aria-label={t.ai.name} inert={!open} aria-hidden={!open}>
        <header className="ai-panel-head">
          <span className="ai-badge"><LockAiIcon size={18} /></span>
          <div>
            <b>{t.ai.name}</b>
            <small>{t.ai.tagline}</small>
          </div>
          <button className="ai-close" onClick={() => setOpen(false)} aria-label={t.ai.close}>×</button>
        </header>
        {open && <LockAiChat mode="tutor" greeting={t.ai.greeting} suggestions={t.ai.suggestions} />}
      </section>
      <button className={`ai-fab${open ? ' is-open' : ''}`} onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <LockAiIcon size={20} />
        <span>{t.ai.open}</span>
      </button>
    </div>
  );
}
