"use client";
import Link from "next/link";
import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { writeCid } from "@/lib/cid-client";
import { syncNow } from "@/app/(app)/clients/actions";
import { deletePeriod } from "@/app/(app)/performance/actions";

/** Client, period and sync controls of the Performance page */
export default function PerformanceBar({ clients, id, periods, period }: { clients: { id: string; name: string }[]; id: string; periods: { from: string; to: string }[]; period: string }) {
  const router = useRouter(), step = useSearchParams().get("step");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const keep = step ? `&step=${step}` : "";
  const run = async (f: () => Promise<{ ok: boolean; message: string }>, done: () => void) => {
    setBusy(true); setMsg(null);
    try { const r = await f(); setMsg({ ok: r.ok, text: r.message }); if (r.ok) done(); } catch (e: any) { setMsg({ ok: false, text: e?.message || "Request failed" }); }
    setBusy(false);
  };
  return (
    <div className="pbar">
      <select aria-label="Client" value={id} onChange={(e) => { writeCid(e.target.value); router.push(`/performance?client=${e.target.value}${keep}`); }}>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
      {periods.length > 0 && <select aria-label="Period" value={period} onChange={(e) => router.push(`/performance?client=${id}${e.target.value ? `&period=${e.target.value}` : ""}`)}><option value="">Current period</option>{periods.map((p) => <option key={p.from} value={p.from}>{p.from} → {p.to}</option>)}</select>}
      {period
        ? <button className="btn" style={{ color: "var(--red)" }} disabled={busy} onClick={() => { if (confirm(`Delete archived period ${period}?`)) run(() => deletePeriod(id, period), () => router.push(`/performance?client=${id}`)); }}>Delete period</button>
        : <button className="btn" disabled={busy} onClick={() => run(() => syncNow(id), () => router.refresh())}>{busy ? "Syncing…" : "Sync"}</button>}
      <Link className="btn" href={`/clients/${id}`}>Edit plan</Link>
      {msg && <div className={`msg ${msg.ok ? "" : "err"}`} dir="auto" style={{ flexBasis: "100%", margin: 0 }}>{msg.text}</div>}
    </div>
  );
}
