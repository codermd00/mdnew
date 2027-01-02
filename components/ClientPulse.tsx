"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setClientPriority } from "@/app/(app)/overview/actions";

export type PulseRow = { id: string; name: string; light: "red" | "amber" | "green"; star: boolean; pct: number; time: number; sub: string; ended: boolean; href: string };
const ORDER = { red: 0, amber: 1, green: 2 } as const;

/** Every client at a glance: the bar is the money spent, the mark is the time passed */
export default function ClientPulse({ rows }: { rows: PulseRow[] }) {
  const router = useRouter();
  const [only, setOnly] = useState<"open" | "star" | "all">("open");
  const [pending, start] = useTransition();
  const list = rows.filter((r) => (only === "all" ? true : only === "star" ? r.star : !r.ended)).sort((a, b) => Number(b.star) - Number(a.star) || ORDER[a.light] - ORDER[b.light] || a.name.localeCompare(b.name));
  return (
    <div className="panel">
      <div className="hrow"><h3>Clients</h3><div style={{ display: "flex", gap: 5 }}>{([["open", "Open"], ["star", "Priority"], ["all", "All"]] as const).map(([k, l]) => <button key={k} className={`btab ${only === k ? "on" : ""}`} onClick={() => setOnly(k)}>{l}</button>)}</div></div>
      {list.length === 0 && <div className="sub" style={{ marginTop: 10 }}>{only === "star" ? "Tap a star to add a client here" : "No clients"}</div>}
      {list.map((r) => (
        <div className="pu" key={r.id}>
          <Link href={r.href}><div><b><i className={`lt ${r.light}`} />{r.name}</b><small>{r.sub}</small></div>{!r.ended && <div className="bar"><i style={{ width: `${r.pct}%` }} /><u style={{ left: `${Math.min(99, r.time)}%` }} /></div>}</Link>
          <button className="st" disabled={pending} aria-label={r.star ? `Remove ${r.name} from Priority` : `Add ${r.name} to Priority`} onClick={() => start(async () => { await setClientPriority(r.id, !r.star); router.refresh(); })} style={{ color: r.star ? "var(--orange)" : "var(--t3)" }}>{r.star ? "★" : "☆"}</button>
        </div>
      ))}
    </div>
  );
}
