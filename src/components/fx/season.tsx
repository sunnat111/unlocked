'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useI18n } from '@/components/I18nProvider';
import { fmt } from '@/lib/i18n';
import { isNewYearSeason, newYearNumber } from '@/lib/config';

/** True only in the browser during the New Year season (no hydration mismatch). */
export function useNewYear() {
  const [on, setOn] = useState(false);
  useEffect(() => { setOn(isNewYearSeason()); }, []);
  return on;
}

/** Marks <html data-season="newyear"> so CSS can add garlands and festive accents. */
export function SeasonRoot() {
  const on = useNewYear();
  useEffect(() => {
    if (on) document.documentElement.dataset.season = 'newyear';
    else delete document.documentElement.dataset.season;
  }, [on]);
  return null;
}

export function NewYearBadge({ href }: { href: string }) {
  const on = useNewYear();
  const { t } = useI18n();
  if (!on) return null;
  const y = newYearNumber();
  return (
    <Link href={href} className="ny-badge">
      <span className="ny-tree" aria-hidden>
        <svg viewBox="0 0 24 24" width="18" height="18"><path d="M12 2l3 5h-2l3 5h-2l4 6H6l4-6H8l3-5H9z" fill="#2f9e6b" /><rect x="11" y="18" width="2" height="4" fill="#8a6418" /><circle cx="12" cy="2.5" r="1.6" fill="#d5a13c" /></svg>
      </span>
      <b>{fmt(t.season.badge, { y })}</b>
      <span className="ny-line">{fmt(t.season.line, { y })}</span>
      <span className="arrow" aria-hidden>→</span>
    </Link>
  );
}
