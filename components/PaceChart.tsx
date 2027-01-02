"use client";
import { useEffect, useRef, useState } from "react";

/** Spend so far (solid), plan (dashed) and where it is heading (dotted) */
export default function PaceChart({ days, len, budget, projected, tone }: { days: number[]; len: number; budget: number; projected: number | null; tone: "bad" | "ok" }) {
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(600);
  useEffect(() => {
    const el = box.current; if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.max(240, el.clientWidth)));
    ro.observe(el); return () => ro.disconnect();
  }, []);
  const H = 210, L = 6, R = 6, B = 24, T = 26, k = days.length - 1, last = days[k] || 0;
  const max = Math.max(budget, last, projected || 0, 1) * 1.05;
  const x = (i: number) => L + (W - L - R) * (i / Math.max(1, len - 1)), y = (v: number) => H - B - (H - B - T) * (v / max);
  const line = days.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join("");
  const c = tone === "bad" ? "var(--red)" : "var(--green)";
  return (
    <div ref={box}>
      <svg width={W} height={H} role="img" aria-label={`Spent $${Math.round(last)} of $${Math.round(budget)}`} style={{ display: "block" }}>
        <line x1={L} x2={W - R} y1={H - B} y2={H - B} stroke="var(--border)" />
        <path d={`M${x(0)} ${y(budget / Math.max(1, len))}L${x(len - 1)} ${y(budget)}`} stroke="var(--t3)" strokeWidth="1.5" strokeDasharray="5 5" fill="none" />
        {k >= 0 && <><path d={`${line}L${x(k)} ${H - B}L${x(0)} ${H - B}Z`} fill="var(--blue2)" opacity=".12" /><path d={line} stroke="var(--blue2)" strokeWidth="2.5" fill="none" strokeLinejoin="round" /></>}
        {k >= 0 && projected !== null && k < len - 1 && <path d={`M${x(k)} ${y(last)}L${x(len - 1)} ${y(projected)}`} stroke={c} strokeWidth="2" strokeDasharray="2 5" fill="none" />}
        {k >= 0 && <circle cx={x(k)} cy={y(last)} r="4.5" fill="var(--blue2)" />}
        <text x={W - R} y={Math.max(12, y(Math.max(budget, projected || 0)) - 9)} textAnchor="end" fontSize="11.5" fill="var(--t2)">{projected !== null && Math.abs(projected - budget) > budget * 0.03 ? `Heading to $${Math.round(projected).toLocaleString("en-US")} · ` : ""}Plan ${Math.round(budget).toLocaleString("en-US")}</text>
        <text x={L} y={H - 7} fontSize="11.5" fill="var(--t3)">Day 1</text>
        <text x={W - R} y={H - 7} textAnchor="end" fontSize="11.5" fill="var(--t3)">Day {len}</text>
      </svg>
    </div>
  );
}
