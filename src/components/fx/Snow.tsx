'use client';
import { useEffect, useRef } from 'react';

/** Gentle falling snow on a canvas that fills its positioned parent. Pauses offscreen / hidden tab. */
export function Snow({ density = 1 }: { density?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let w = 0, h = 0, raf = 0, visible = true, last = 0;
    type Flake = { x: number; y: number; r: number; vy: number; vx: number; phase: number; a: number; gold: boolean };
    let flakes: Flake[] = [];
    const make = (top = false): Flake => ({
      x: Math.random() * w,
      y: top ? -10 : Math.random() * h,
      r: 0.8 + Math.random() * 2.4,
      vy: 18 + Math.random() * 36,
      vx: -6 + Math.random() * 12,
      phase: Math.random() * Math.PI * 2,
      a: 0.35 + Math.random() * 0.55,
      gold: Math.random() < 0.12,
    });
    const resize = () => {
      w = canvas.clientWidth; h = canvas.clientHeight;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = Math.round(Math.min(140, (w * h) / 11000) * density);
      flakes = Array.from({ length: n }, () => make());
    };
    const frame = (t: number) => {
      raf = requestAnimationFrame(frame);
      if (!visible || document.hidden) { last = t; return; }
      const dt = Math.min(0.05, (t - (last || t)) / 1000);
      last = t;
      ctx.clearRect(0, 0, w, h);
      for (const f of flakes) {
        f.phase += dt * 1.3;
        f.y += f.vy * dt;
        f.x += (f.vx + Math.sin(f.phase) * 14) * dt;
        if (f.y > h + 6 || f.x < -10 || f.x > w + 10) Object.assign(f, make(true));
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = f.gold ? `rgba(231,196,124,${f.a})` : `rgba(255,255,255,${f.a})`;
        ctx.fill();
      }
    };
    resize();
    raf = requestAnimationFrame(frame);
    const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting));
    io.observe(canvas);
    window.addEventListener('resize', resize);
    return () => { cancelAnimationFrame(raf); io.disconnect(); window.removeEventListener('resize', resize); };
  }, [density]);
  return <canvas ref={ref} className="snow-canvas" aria-hidden />;
}
