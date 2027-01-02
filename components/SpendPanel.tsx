"use client";
import { useState } from "react";
import LineChart from "./LineChart";
import PaceChart from "./PaceChart";

/** The same money seen two ways: added up against the plan, or day by day */
export default function SpendPanel({ total, daily, len, budget, projected, tone }: { total: number[]; daily: { day: string; spend: number }[]; len: number; budget: number; projected: number | null; tone: "bad" | "ok" }) {
  const [view, setView] = useState<"total" | "daily">("total");
  return (
    <>
      <div style={{ display: "flex", gap: 5, margin: "10px 0" }}>
        <button className={`btab ${view === "total" ? "on" : ""}`} onClick={() => setView("total")}>Against plan</button>
        <button className={`btab ${view === "daily" ? "on" : ""}`} onClick={() => setView("daily")}>Per day</button>
      </div>
      {view === "total" ? <PaceChart days={total} len={len} budget={budget} projected={projected} tone={tone} />
        : <LineChart labels={daily.map((d) => d.day)} series={[{ name: "Spend", color: "#7aa2e3", fill: true, axis: "left", fmt: (v) => "$" + v.toFixed(2), values: daily.map((d) => d.spend) }]} height={200} split={false} />}
    </>
  );
}
