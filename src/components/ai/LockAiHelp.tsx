'use client';
import { useState } from 'react';
import { useI18n } from '@/components/I18nProvider';
import { lockAiEnabled } from '@/lib/lockAi';
import { LockAiChat, LockAiIcon } from './LockAiChat';

/** Inline helper under a question: a hint before answering, an explanation after. */
export function LockAiHelp({ questionId, answered, studentAnswer }: { questionId: string; answered: boolean; studentAnswer?: string | number | null }) {
  const { t } = useI18n();
  const [mode, setMode] = useState<'hint' | 'explain' | null>(null);
  if (!lockAiEnabled) return null;
  const wanted = answered ? 'explain' : 'hint';
  if (mode !== wanted) {
    return (
      <button type="button" className="ai-chip" onClick={() => setMode(wanted)}>
        <LockAiIcon size={16} />
        {answered ? t.ai.explain : t.ai.hint}
      </button>
    );
  }
  return (
    <div className="ai-inline">
      <div className="ai-inline-head">
        <span className="ai-badge"><LockAiIcon size={16} /></span>
        <b>{t.ai.name}</b>
        <button className="ai-close" onClick={() => setMode(null)} aria-label={t.ai.close}>×</button>
      </div>
      <LockAiChat key={`${mode}-${questionId}`} compact mode={mode} questionId={questionId} studentAnswer={studentAnswer} autoPrompt={mode === 'hint' ? t.ai.hintPrompt : t.ai.explainPrompt} />
    </div>
  );
}

/** Shown in the timed test toolbar: Lock AI is locked until the results. */
export function LockAiLocked() {
  const { t } = useI18n();
  if (!lockAiEnabled) return null;
  return (
    <button type="button" className="test-tool ai-locked" aria-disabled="true" title={t.ai.lockedBody}>
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><rect x="5" y="10" width="14" height="10" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></svg>
      <span>{t.ai.locked}</span>
      <span className="ai-locked-tip" role="tooltip">{t.ai.lockedBody}</span>
    </button>
  );
}
