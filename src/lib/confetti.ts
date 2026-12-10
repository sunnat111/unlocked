// Small dependency-free confetti burst. No-op with reduced motion.
import { isNewYearSeason } from './config';

export function confetti(opts: { x?: number; y?: number; count?: number } = {}) {
  if (typeof window === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const canvas = document.createElement('canvas');
  canvas.className = 'confetti-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d')!;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const W = window.innerWidth, H = window.innerHeight;
  canvas.width = W * dpr; canvas.height = H * dpr;
  ctx.scale(dpr, dpr);
  const colors = isNewYearSeason()
    ? ['#d5a13c', '#e7c47c', '#ffffff', '#2f9e6b', '#c8443a', '#2c4271']
    : ['#d5a13c', '#e7c47c', '#2c4271', '#ffffff', '#5b7bc0'];
  const ox = (opts.x ?? 0.5) * W, oy = (opts.y ?? 0.35) * H;
  const parts = Array.from({ length: opts.count ?? 140 }, () => {
    const a = Math.random() * Math.PI * 2, s = 4 + Math.random() * 9;
    return { x: ox, y: oy, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 6, w: 5 + Math.random() * 6, h: 3 + Math.random() * 4, rot: Math.random() * 6, vr: -0.3 + Math.random() * 0.6, c: colors[(Math.random() * colors.length) | 0], life: 0 };
  });
  const start = performance.now();
  const step = (t: number) => {
    const el = t - start;
    ctx.clearRect(0, 0, W, H);
    for (const p of parts) {
      p.vy += 0.25; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.rot += p.vr;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - el / 2600);
      ctx.translate(p.x, p.y); ctx.rotate(p.rot);
      ctx.fillStyle = p.c; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
    }
    if (el < 2600) requestAnimationFrame(step);
    else canvas.remove();
  };
  requestAnimationFrame(step);
}
