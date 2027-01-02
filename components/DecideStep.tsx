"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveReview } from "@/app/(app)/clients/plan-actions";
import { loadPostResults, type PostResultRow } from "@/app/(app)/content/results-actions";
import { adVerdict, CHOICES } from "@/lib/plan";
import { TYPE_LABEL, type CampaignType } from "@/lib/results";

/** Numbers only the client knows, then the decision */
export function ReviewForm({ clientId, ask, initial }: { clientId: string; ask: { store: boolean; msgs: number; from: string; to: string; goal: number | null } | null; initial: { bookings: string; choice: string; reason: string } }) {
  const router = useRouter();
  const [f, setF] = useState(initial);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const save = (withChoice: boolean) => start(async () => {
    if (withChoice && !f.choice) { setMsg({ ok: false, text: "Choose a decision first" }); return; }
    const r = await saveReview({ clientId, ...f, choice: withChoice ? f.choice : initial.choice });
    setMsg({ ok: r.ok, text: r.message });
    if (r.ok) router.refresh();
  });
  return (
    <div className="panel">
      {ask && (
        <>
          <h3>{ask.store ? "Orders" : "Bookings"}</h3>
          <p className="ar" dir="rtl" style={{ textAlign: "right", margin: "4px 0 10px" }}>{ask.store ? "كم طلب شراء جاء من رسائل الصفحة" : "كم شخصًا جاء من الإعلانات وحجز في المكان"} من <bdi>{ask.from}</bdi> إلى <bdi>{ask.to}</bdi>؟</p>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
            <input type="number" min="0" step="1" inputMode="numeric" aria-label={ask.store ? "Orders" : "Bookings"} style={{ width: 120 }} value={f.bookings} onChange={(e) => setF({ ...f, bookings: e.target.value })} />
            <button className="btn" disabled={pending || !f.bookings.trim()} onClick={() => save(false)}>{ask.goal === null ? "Save" : "Update decision"}</button>
            <small style={{ color: "var(--t2)" }}>from {ask.msgs.toLocaleString("en-US")} messages{f.bookings.trim() && ask.msgs > 0 ? ` = ${Math.round((Number(f.bookings) / ask.msgs) * 100)}%` : ""}{ask.goal === null ? "" : ` · goal ${Math.round(ask.goal * 100)}%`}</small>
          </div>
        </>
      )}
      <h3 style={{ marginTop: ask ? 18 : 0 }}>Your decision</h3>
      <div className="opts" role="radiogroup" aria-label="Decision">
        {CHOICES.map((c) => <button key={c.k} type="button" role="radio" aria-checked={f.choice === c.k} className={`btab ${f.choice === c.k ? "on" : ""}`} onClick={() => setF({ ...f, choice: c.k })}>{c.t}</button>)}
      </div>
      <input dir="auto" aria-label="Reason" placeholder="Reason" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
      <div className="acts" style={{ justifyContent: "flex-start", marginTop: 12 }}>
        <button className="btn pri" disabled={pending} onClick={() => save(true)}>{pending ? "…" : "Save decision"}</button>
        {msg && <span className={`msg ${msg.ok ? "" : "err"}`} style={{ margin: "auto 0" }}>{msg.text}</span>}
      </div>
    </div>
  );
}

const TONE = { win: "ok", ok: "mute", watch: "warn", stop: "bad", wait: "mute" } as const;

/** Winner and loser: live from Meta, only when asked */
export function AdsJudge({ clientId, target, type }: { clientId: string; target: number | null; type: CampaignType }) {
  const [rows, setRows] = useState<PostResultRow[] | null>(null);
  const [err, setErr] = useState("");
  const [pending, start] = useTransition();
  const load = () => start(async () => {
    setErr("");
    const r = await loadPostResults(clientId, "period");
    if (r.ok) setRows(r.rows.filter((x) => x.type === type && x.spend >= 0.5)); else setErr(r.message);
  });
  const unit = type === "reach" ? 1000 : 1, price = (v: number) => "$" + (v < 0.001 ? v.toFixed(4) : v < 0.1 ? v.toFixed(3) : v.toFixed(2)) + (type === "reach" ? " /1K" : "");
  const tot = (rows || []).reduce((s, x) => s + x.spend, 0), res = (rows || []).reduce((s, x) => s + x.result, 0) / unit, avg = res ? tot / res : null;
  const list = (rows || []).map((x) => ({ x, v: adVerdict({ spend: x.spend, result: x.result / unit }, target, avg) }));
  const waste = list.filter((l) => l.v.k === "stop" && l.x.active).reduce((s, l) => s + l.x.spend, 0);
  return (
    <div className="panel">
      <div className="hrow"><h3>Ads: winner and loser</h3><button className="btn" onClick={load} disabled={pending}>{pending ? "Loading…" : rows ? "Reload" : "Load from Meta"}</button></div>
      {err && <div className="msg err" dir="auto">{err}</div>}
      {rows && rows.length === 0 && <div className="sub">No {TYPE_LABEL[type].toLowerCase()} ads spent in this period</div>}
      {list.map(({ x, v }) => (
        <div className="adr" key={x.key}>
          {x.thumb ? <img src={x.thumb} alt="" loading="lazy" /> : <span className="noimg" />}
          <div><b dir="auto">{x.name}</b><small>${x.spend.toFixed(2)} · {x.result.toLocaleString("en-US")} {type === "messages" ? "messages" : type === "reach" ? "reach" : "results"} · {x.result ? price((x.spend / x.result) * unit) : "—"}</small></div>
          <span className={`chip ${!x.active ? "mute" : TONE[v.k]}`}>{x.active ? v.t : v.k === "stop" ? "Stopped, right call" : v.k === "win" ? "Stopped, was the best" : "Stopped"}</span>
        </div>
      ))}
      {rows && rows.length > 0 && <div className="sub" style={{ marginTop: 10 }}>Average {avg ? price(avg) : "—"}{waste > 0 ? ` · $${waste.toFixed(2)} spent on ads to stop` : ""}</div>}
    </div>
  );
}
