import { useEffect, useRef } from "react";
import { calm } from "../lib";
/** Midnight: the clock's own segments fly up as fireworks. Drawn on one canvas so a small streaming server can keep up. */
export function Burst({ seconds = 40, soft = false }: { seconds?: number; soft?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (calm()) return;
    const c = ref.current!, g = c.getContext("2d")!, began = performance.now(); let raf = 0, last = began, next = 0;
    type P = { x: number; y: number; vx: number; vy: number; a: number; w: number; life: number; age: number; col: string; len: number }; let ps: P[] = [];
    const size = () => { c.width = innerWidth; c.height = innerHeight; }; size(); addEventListener("resize", size);
    const frame = (t: number) => {
      const dt = Math.min(0.05, (t - last) / 1000), on = (t - began) / 1000; last = t;
      if (on < seconds && t > next) {
        next = t + (on < 6 ? (soft ? 620 : 420) : soft ? 1300 : 900); const side = Math.random(), x = c.width * (soft ? (side < 0.5 ? 0.02 + side * 0.36 : 0.8 + (side - 0.5) * 0.36) : 0.12 + side * 0.76), y = c.height * (0.12 + Math.random() * 0.42), n = innerWidth < 700 ? 34 : 64, v = Math.min(c.width, c.height) * (0.34 + Math.random() * 0.22), green = Math.random() < (soft ? 0.6 : 0.34);
        for (let i = 0; i < n; i++) { const a = (i / n) * 6.283, s = v * (0.62 + 0.38 * ((i * 7) % 5) / 4); ps.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, a, w: 0, life: 1.5 + Math.random() * 0.9, age: 0, col: green ? "#2af48f" : soft ? "#a9b3ae" : "#fff", len: 9 + v * 0.03 }); }
      }
      g.clearRect(0, 0, c.width, c.height); ps = ps.filter((p) => (p.age += dt) < p.life);
      for (const p of ps) {
        const d = Math.exp(-2.1 * dt); p.vx *= d; p.vy = p.vy * d + 120 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.a = Math.atan2(p.vy, p.vx);
        const l = p.len, h = l * 0.17; g.save(); g.globalAlpha = Math.min(1, (p.life - p.age) * 1.6); g.translate(p.x, p.y); g.rotate(p.a); g.fillStyle = p.col;
        g.beginPath(); g.moveTo(-l, 0); g.lineTo(-l + h, -h); g.lineTo(l - h, -h); g.lineTo(l, 0); g.lineTo(l - h, h); g.lineTo(-l + h, h); g.fill(); g.restore();
      }
      if (on < seconds || ps.length) raf = requestAnimationFrame(frame); else g.clearRect(0, 0, c.width, c.height);
    };
    raf = requestAnimationFrame(frame); return () => { cancelAnimationFrame(raf); removeEventListener("resize", size); };
  }, [seconds, soft]);
  return <canvas ref={ref} className="burst" aria-hidden="true" />;
}
