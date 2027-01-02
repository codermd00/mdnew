"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveSales } from "@/app/(app)/clients/plan-actions";
import type { SalesRow } from "@/lib/sales";

const usd = (v: number) => "$" + v.toLocaleString("en-US", { maximumFractionDigits: v < 100 ? 2 : 0 });
const int = (v: number) => Math.round(v).toLocaleString("en-US");
const dm = (d: string) => `${+d.slice(8, 10)}/${+d.slice(5, 7)}`;

/** Periods side by side: spend, results, sales and what each dollar returned */
export default function SalesTable({ clientId, rows, label, costs, store, msgs, ready }: { clientId: string; rows: SalesRow[]; label: string; costs: string[]; store: boolean; msgs: boolean; ready: boolean }) {
  const router = useRouter();
  const [edit, setEdit] = useState(false);
  const [f, setF] = useState<Record<string, { count: string; price: string }>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const str = (v: number | null) => (v === null ? "" : String(v));
  const open = () => { setF(Object.fromEntries(rows.map((r) => [r.from, { count: str(r.open ? r.extra : r.typed), price: str(r.ownPrice) }]))); setMsg(null); setEdit(true); };
  const set = (from: string, k: "count" | "price", v: string) => setF({ ...f, [from]: { ...f[from], [k]: v } });
  // an empty average takes the nearest earlier one, as in the saved table
  const hint = (from: string) => {
    const typed = rows.filter((r) => f[r.from]?.price.trim()).sort((a, b) => (a.from < b.from ? -1 : 1));
    const r = [...typed].reverse().find((x) => x.from <= from) || typed[0];
    return r ? f[r.from].price : "";
  };
  const save = () => start(async () => {
    const r = await saveSales({ clientId, rows: rows.map((x) => ({ from: x.from, open: x.open, count: f[x.from].count, price: f[x.from].price })) });
    setMsg({ ok: r.ok, text: r.message });
    if (r.ok) { setEdit(false); router.refresh(); }
  });
  const period = (r: SalesRow) => <><span style={{ whiteSpace: "nowrap" }}>{dm(r.from)} → {dm(r.to)}</span>{r.now && <small>{r.open ? "so far" : "this period"}</small>}</>;
  const partial = (r: SalesRow) => !!r.note && r.note !== "from CRM";
  const what = store ? "Orders" : "Bookings";
  return (
    <div className="panel st">
      <div className="hrow"><h3>Periods compared</h3>{!edit && ready && <button className="btn" onClick={open}>{rows.some((r) => r.price) ? "Edit sales" : "Add sales"}</button>}</div>
      {edit ? (
        <>
          <div className="say ar" dir="rtl">اكتب عدد {store ? "الطلبات" : "الحجوزات"} في كل فترة سابقة، ومتوسط سعر {store ? "الطلب" : "الحجز"} بالدولار. {store ? "الفترة الحالية تُحسب وحدها." : "الفترة الحالية تُحسب من إدخالك الأسبوعي، واكتب فيها فقط ما كان قبل أول إدخال."} إذا كان السعر نفسه، فاكتبه مرة واحدة.</div>
          <div className="se hd"><span>Period</span><span>{what}</span><span>Average ($)</span></div>
          {rows.map((r) => (
            <div className="se" key={r.from}>
              <span>{period(r)}</span>
              {r.open && store ? <b>{r.auto === null ? "—" : int(r.auto)}</b>
                : <label><input type="number" min="0" step="1" inputMode="numeric" aria-label={`${what} ${r.from}`} placeholder={r.open ? "0" : r.auto === null && r.extra === null ? "" : String((r.auto || 0) + (r.extra || 0))} value={f[r.from].count} onChange={(e) => set(r.from, "count", e.target.value)} />{r.open && <small>{r.auto === null ? "before weekly entries" : `+ ${int(r.auto)} entered weekly`}</small>}</label>}
              <input type="number" min="0" step="any" inputMode="decimal" aria-label={`Average ${r.from}`} placeholder={hint(r.from)} value={f[r.from].price} onChange={(e) => set(r.from, "price", e.target.value)} />
            </div>
          ))}
          <div className="acts" style={{ justifyContent: "flex-start", marginTop: 12 }}><button className="btn pri" disabled={pending} onClick={save}>{pending ? "…" : "Save sales"}</button><button className="btn" disabled={pending} onClick={() => setEdit(false)}>Cancel</button></div>
        </>
      ) : (
        <table><thead><tr><th>Period</th><th>Spend</th><th>{label}</th><th>{what}</th><th>Sales</th><th>ROAS</th></tr></thead>
          <tbody>{rows.map((r, i) => (
            <tr key={r.from} className={r.now ? "on" : ""}>
              <td>{period(r)}</td><td>{usd(r.spend)}</td>
              <td>{int(r.results)}<small>{costs[i]}</small></td>
              <td>{r.sold === null ? "—" : int(r.sold)}
                {/* a part of the days cannot be set against the messages and spend of all of them */}
                {r.sold !== null && (partial(r) ? <small>{r.note}</small> : r.sold > 0 && <>{msgs && r.results > 0 && <small>{((r.sold / r.results) * 100).toFixed(1)}%</small>}<small>{usd(r.spend / r.sold)} each</small></>)}</td>
              <td>{r.revenue === null ? "—" : usd(r.revenue)}</td>
              <td><b>{r.roas === null ? "—" : `${r.roas >= 10 ? r.roas.toFixed(0) : r.roas.toFixed(1)}x`}</b></td>
            </tr>
          ))}</tbody></table>
      )}
      {msg && <div className={`msg ${msg.ok ? "" : "err"}`} style={{ marginBottom: 0 }}>{msg.text}</div>}
      {!ready && <div className="msg err">Run sql/034_sales.sql in Supabase</div>}
    </div>
  );
}
