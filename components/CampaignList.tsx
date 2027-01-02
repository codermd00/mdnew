"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { campaignBreakdown } from "@/app/(app)/performance/actions";
import type { AdSetDTO, BreakdownRow, CampaignDTO, DailyRow } from "@/lib/campaigns";
import type { Alloc } from "@/lib/plan";
import { cprValue, TYPE_LABEL, type CampaignType } from "@/lib/results";
import { EditGoalButton } from "./ClientPageEdit";
import BreakdownPanel from "./BreakdownPanel";
import LineChart from "./LineChart";

const money = (v: number) => "$" + v.toLocaleString("en-US", { maximumFractionDigits: Math.abs(v) < 100 ? 2 : 0 });
const num = (v: number) => Math.round(v).toLocaleString("en-US");
const cost = (t: CampaignType, v: number | null) => (v === null ? "—" : "$" + (v < 0.001 ? v.toFixed(4) : v < 0.01 ? v.toFixed(3) : v.toFixed(2)) + (t === "reach" ? " /1K" : ""));
const STATUS: Record<string, [string, string]> = { achieved: ["Achieved", "ok"], on_track: ["On track", "ok"], late: ["Late", "bad"], missed: ["Missed", "bad"], no_target: ["", ""] };
const UNIT: Record<string, [string, string]> = { messages: ["messages", "per message"], reach: ["people reached", "per 1,000 people"], engagement: ["engagements", "per engagement"], visit: ["visits", "per visit"], leads: ["leads", "per lead"], thruplay: ["video views", "per view"], sales: ["website purchases", "per purchase"], msg_sales: ["purchases", "per purchase"] };
const unit = (t: string) => UNIT[t] || ["results", "per result"];
const price = (t: CampaignType, v: number | null) => cost(t, v).replace(" /1K", "");
const stopped = (c: CampaignDTO) => !!c.status && c.status !== "ACTIVE";
const Delta = ({ now, before }: { now: number | null; before: number | null }) => now === null || !before ? null
  : <b style={{ whiteSpace: "nowrap", color: Math.abs(now / before - 1) < 0.05 ? "var(--t3)" : now <= before ? "var(--green)" : "var(--red)" }}>{now <= before ? "▼" : "▲"} {Math.round(Math.abs(now / before - 1) * 100)}%</b>;

/** The three numbers of a type or a campaign, each with its name under it */
function Numbers({ spend, of, result, target, t, value, before }: { spend: number; of: number | null; result: number; target?: number | null; t: CampaignType; value: number | null; before: number | null }) {
  return (
    <>
      <span className="nb"><b>{money(spend)}</b><small>{of ? `of ${money(of)}` : "spent"}</small></span>
      <span className="nb"><b>{num(result)}</b><small>{target ? `of ${num(target)} ` : ""}{unit(t)[0]}</small></span>
      <span className="nb"><b>{price(t, value)} <Delta now={value} before={before} /></b><small>{unit(t)[1]}</small></span>
    </>
  );
}
const Arrow = ({ up }: { up: boolean }) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d={up ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6"} /></svg>;
const TYPE_WORD = /^(msg|msgs|messages?|eng|engagement|reach|visits?|leads?|thruplay|web|sales)$/i;

/** One line per campaign type. A tap shows its campaigns, a tap on a campaign shows its details. */
export default function CampaignList({ clientId, campaigns, adsets, daily, alloc, from, to, today, editable }: {
  clientId: string; campaigns: CampaignDTO[]; adsets: AdSetDTO[]; daily: DailyRow[]; alloc: Alloc | null; from: string; to: string; today: string; editable: boolean;
}) {
  const [type, setType] = useState<CampaignType | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [old, setOld] = useState(false);
  const onlyBuyers = !campaigns.some((c) => c.type === "messages"); // messages campaigns optimised for purchases spend the messages budget
  const planned = (t: CampaignType): number | null => (!alloc ? null : t === "msg_sales" ? (onlyBuyers ? Number(alloc.messages) : null) : t in alloc ? Number(alloc[t as keyof Alloc]) : null);
  const types = useMemo(() => {
    const spend = (t: CampaignType) => campaigns.filter((c) => c.type === t).reduce((s, c) => s + c.spend, 0);
    const all = new Set<CampaignType>(campaigns.map((c) => c.type));
    for (const t of ["messages", "reach", "engagement", "visit", "sales"] as const) if (alloc && Number(alloc[t]) > 0 && !(t === "messages" && all.has("msg_sales") && !all.has("messages"))) all.add(t);
    return [...all].map((t) => ({ t, spend: spend(t) })).sort((a, b) => b.spend - a.spend || (planned(b.t) || 0) - (planned(a.t) || 0));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaigns, alloc]);
  const videoViews = types.find((x) => x.t === "thruplay")?.spend || 0, buyers = types.find((x) => x.t === "msg_sales")?.spend || 0;
  // "DR. X | MSG | Area | 12/18": the client's name and the type are already on the screen
  const parts = (n: string) => n.split("|").map((x) => x.trim()).filter(Boolean);
  const first = campaigns.length > 1 && campaigns.every((c) => parts(c.name).length > 1 && parts(c.name)[0].toLowerCase() === parts(campaigns[0].name)[0].toLowerCase());
  const label = (n: string) => { const k = parts(n).filter((x, i) => !(first && i === 0) && !TYPE_WORD.test(x)); return k.length ? k.join(" · ") : n; };
  const pick = (t: CampaignType, list: CampaignDTO[]) => { setType(type === t ? null : t); setOld(list.every(stopped)); setOpen(list.length === 1 ? list[0].id : null); };

  return (
    <div className="panel" id="campaigns">
      <div className="hrow"><h3>Campaigns</h3>{campaigns.some((c) => c.prevCpr !== null) && <small style={{ color: "var(--t2)" }}>▲▼ cost against last period</small>}</div>
      {types.length === 0 && <div className="sub">No campaigns with spend in this period</div>}
      {types.map(({ t, spend }) => {
        const list = campaigns.filter((c) => c.type === t), plan = planned(t), live = list.filter((c) => !stopped(c)), off = list.filter(stopped), on = type === t;
        const res = list.reduce((s, c) => s + c.result, 0), pSpend = list.reduce((s, c) => s + c.prevSpend, 0), pRes = list.reduce((s, c) => s + c.prevResult, 0);
        const used = t === "engagement" ? spend + videoViews : t === "messages" ? spend + buyers : spend, over = !!plan && used > plan * 1.05, extra = !!alloc && t !== "thruplay" && !(t === "msg_sales" && !onlyBuyers && Number(alloc.messages) > 0) && !plan && spend > 1;
        const [chip, tone] = spend === 0 ? ["Not started", "mute"] : extra ? ["Not in the plan", "bad"] : over ? ["Over its plan", "bad"] : !live.length ? ["Stopped", "mute"]
          : live.some((c) => c.progress.status === "late" || c.progress.status === "missed") ? ["Late", "bad"] : live.some((c) => c.progress.status !== "no_target") ? ["On track", "ok"] : ["", ""];
        return (
          <section className={`ct ${on ? "on" : ""}`} key={t}>
            <button className="cr" aria-expanded={on} disabled={!list.length} onClick={() => pick(t, list)}>
              <span className="nm">{TYPE_LABEL[t]}</span><Numbers spend={spend} of={plan} result={res} t={t} value={cprValue(t, spend, res)} before={cprValue(t, pSpend, pRes)} />
              <span className="st">{chip && <span className={`chip sm ${tone}`}>{chip}</span>}</span>{list.length ? <Arrow up={on} /> : <i />}
            </button>
            {on && <div className="cs">
              {[...live, ...(old ? off : [])].map((c) => {
                const [name, cls] = stopped(c) ? ["Stopped", "mute"] : STATUS[c.progress.status], alert = c.findings.find((f) => f.level !== "ok"), sel = open === c.id;
                return (
                  <div className={`cp ${sel ? "on" : ""}`} key={c.id}>
                    <button className="cr" aria-expanded={sel} title={c.name} onClick={() => setOpen(sel ? null : c.id)}>
                      <span className="nm" dir="auto">{label(c.name)}</span><Numbers spend={c.spend} of={c.goalBudget} result={c.result} target={c.progress.target} t={c.type} value={c.cpr} before={c.prevCpr} />
                      <span className="st">{name && <span className={`chip sm ${cls}`}>{name}</span>}</span><Arrow up={sel} />
                      {alert && !sel && <span className="ar wr" dir="rtl">{alert.title}</span>}
                    </button>
                    {sel && <Detail c={c} clientId={clientId} adsets={adsets.filter((a) => a.campaignId === c.id)} daily={daily.filter((d) => d.campaignId === c.id)} from={from} to={to} today={today} editable={editable} />}
                  </div>
                );
              })}
              {off.length > 0 && live.length > 0 && <button className="btn so" onClick={() => setOld(!old)}>{old ? "Hide stopped" : `Show stopped (${off.length})`}</button>}
            </div>}
          </section>
        );
      })}
    </div>
  );
}

function Detail({ c, clientId, adsets, daily, from, to, today, editable }: { c: CampaignDTO; clientId: string; adsets: AdSetDTO[]; daily: DailyRow[]; from: string; to: string; today: string; editable: boolean }) {
  const [rows, setRows] = useState<BreakdownRow[] | null>(null);
  const [err, setErr] = useState("");
  const [pick, setPick] = useState<{ day: string; n: number } | null>(null);
  useEffect(() => {
    let live = true;
    campaignBreakdown(c.id, from).then((r) => { if (!live) return; if (!r.ok) setErr(r.message); setRows(r.rows); }).catch(() => { if (live) { setErr("The details could not be loaded"); setRows([]); } });
    return () => { live = false; };
  }, [c.id, from]);
  const per = c.type === "reach" ? 1000 : 1, p = c.progress;
  const facts: [string, React.ReactNode, React.ReactNode][] = [
    ["Target reached", p.pct !== null ? `${Math.round(p.pct)}%` : "—", p.target ? "" : "No target set"],
    ["Expected at the end", p.forecast !== null ? num(p.forecast) : "—", p.target && p.forecast !== null ? `${Math.round((p.forecast / p.target) * 100)}% of target` : unit(c.type)[0]],
    ["Budget left", p.balance !== null ? money(p.balance) : "—", c.goalBudget ? "" : "No budget set"],
    ...(c.prevCpr !== null ? [["Cost last period", price(c.type, c.prevCpr), unit(c.type)[1]] as [string, React.ReactNode, React.ReactNode]] : []),
    ...(c.messages !== null ? [["Messages", num(c.messages), c.messages > 0 ? `${money(c.spend / c.messages)} each` : ""] as [string, React.ReactNode, React.ReactNode]] : []),
    ...(c.leads > 0 ? [["Leads", num(c.leads), `${money(c.spend / c.leads)} each`] as [string, React.ReactNode, React.ReactNode]] : []),
  ];
  return (
    <div className="cpd">
      <div className="fx">{facts.map(([l, v, s]) => <div key={l}><small>{l}</small><b>{v}</b><small>{s}</small></div>)}</div>
      {editable && <div className="acts" style={{ justifyContent: "flex-start" }}>
        <EditGoalButton campaignId={c.id} name={c.name} typeLabel={TYPE_LABEL[c.type]} periodStart={from} budget={c.goalBudget} target={c.goalTarget} />
        <Link className="btn" style={{ padding: "5px 12px", fontSize: 12 }} href={`/tasks?client=${clientId}&day=${today}`}>Add a note</Link>
      </div>}
      {c.findings.map((f, i) => <div className={`fnd ${f.level}`} key={i} dir="rtl"><b>{f.title}</b>{f.cause && <div className="c">{f.cause}</div>}{f.action && <div className="a">← {f.action}</div>}</div>)}
      <LineChart onPick={(day) => setPick((d) => ({ day, n: (d?.n || 0) + 1 }))} labels={daily.map((d) => d.day)} height={220} split={false} partialLast={daily[daily.length - 1]?.day === today} series={[
        { name: `Results (${TYPE_LABEL[c.type]})`, color: "#7aa2e3", fill: true, axis: "left", values: daily.map((d) => d.results) },
        { name: c.type === "reach" ? "Cost /1K" : "Cost", color: "#f5c261", axis: "right", fmt: (v) => "$" + (v < 0.01 ? v.toFixed(4) : v.toFixed(2)), values: daily.map((d) => (d.results > 0 ? (d.spend / d.results) * per : null)) },
      ]} />
      {err && <div className="msg err">{err}</div>}
      {rows === null ? <div className="sub">Loading regions, ages and platforms…</div> : <BreakdownPanel dayPick={pick} range={{ min: from, max: to < today ? to : today }} campaigns={[c]} adsets={adsets} breakdown={rows} initial={c.id} />}
    </div>
  );
}
