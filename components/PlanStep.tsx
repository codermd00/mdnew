"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { savePlan, type PlanForm } from "@/app/(app)/clients/plan-actions";
import { GOALS, splitBudget, type GoalKind } from "@/lib/plan";
import { diffDays } from "@/lib/dates";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export default function PlanStep({ initial, isNew, typical }: { initial: PlanForm; isNew: boolean; typical: Record<"messages" | "engagement" | "reach", number | null> }) {
  const router = useRouter();
  const [f, setF] = useState(initial);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const set = <K extends keyof PlanForm>(k: K, v: PlanForm[K]) => { setF((x) => ({ ...x, [k]: v })); setMsg(null); };
  const num = (k: "budget" | "videos" | "posts" | "test_budget" | "visit_budget" | "sales_budget" | "target_cost" | "target_engagement" | "target_reach" | "result_rate", label: string, step = "any", hint: number | null = null) => (
    <label className="f">{label}<input type="number" min="0" step={step} inputMode="decimal" placeholder={hint ? `Your average ${hint < 0.1 ? hint.toFixed(3) : hint.toFixed(2)}` : ""} value={f[k]} onChange={(e) => set(k, e.target.value)} /></label>
  );
  const save = () => start(async () => {
    const r = await savePlan(f);
    setMsg({ ok: r.ok, text: r.message });
    if (r.ok) { router.push(`/performance?client=${f.client_id}&step=track`); router.refresh(); }
  });

  const budget = Number(f.budget) || 0, videos = Math.max(0, Math.floor(Number(f.videos) || 0)), posts = Math.max(0, Math.floor(Number(f.posts) || 0));
  const valid = budget > 0 && !!f.period_start && !!f.period_end && f.period_end > f.period_start;
  const aware = f.goal === "awareness";
  const a = splitBudget({ budget, videos, test_budget: Number(f.test_budget), reach: f.reach, visit_budget: Number(f.visit_budget), sales_budget: Number(f.sales_budget), goal: f.goal });
  const len = valid ? diffDays(f.period_start, f.period_end) + 1 : 0, nf = (n: number) => Math.round(n).toLocaleString("en-US");
  const cost = Number(f.target_cost) || 0, msgs = cost ? a.messages / cost : 0, wanted = (msgs * (Number(f.result_rate) || 0)) / 100;
  const eng = Number(f.target_engagement) || 0, rch = Number(f.target_reach) || 0;
  const join = (...x: (string | false | 0)[]) => x.filter(Boolean).join(" · ");
  const day = (v: number) => len > 0 && `$${(v / len).toFixed(2)} a day`;
  const parts = ([
    ["Messages", a.messages, join(day(a.messages), msgs > 0 && `target ${nf(msgs)} messages`, f.goal !== "messages" && wanted > 0 && `${nf(wanted)} ${f.goal}`)],
    ["Website sales", a.sales || 0, join(day(a.sales || 0))],
    ["Reach", a.reach, aware ? join(day(a.reach), rch > 0 && `target ${nf((a.reach / rch) * 1000)} people`) : "5 to 7 days, around the offer"],
    ["Engagement", a.engagement, join(aware && day(a.engagement), aware && eng > 0 && `target ${nf(a.engagement / eng)}`, videos > 0 && `tests ${a.tested} of ${videos} videos`)],
    ["Visit", a.visit, aware ? join(day(a.visit), "profile visits and followers") : ""],
  ] as [string, number, string][]).filter((x) => x[1] > 0);

  return (
    <div className="two">
      <div className="panel">
        <h3>{isNew ? "New plan" : "Plan"}</h3>
        <div className="grid g3 fgrid">
          <label className="f" style={{ gridColumn: "1 / -1" }}>Client goal
            <select value={f.goal} onChange={(e) => set("goal", e.target.value as GoalKind)}>{GOALS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
          </label>
          {num("budget", "Budget ($)")}{num("videos", "Videos", "1")}{num("posts", "Posts", "1")}
          <label className="f">Start<input type="date" value={f.period_start} onChange={(e) => set("period_start", e.target.value)} /></label>
          <label className="f">End<input type="date" value={f.period_end} onChange={(e) => set("period_end", e.target.value)} /></label>
        </div>
        {!aware && <label className="ck"><input type="checkbox" checked={f.reach} onChange={(e) => set("reach", e.target.checked)} /><span>Reach campaign: there is an offer, an opening or a new service</span></label>}
        <div className="grid g3 fgrid" style={{ borderTop: "1px solid var(--border)", paddingTop: 14 }}>
          {aware ? <>{num("target_reach", "Max cost per 1,000 reach ($)", "any", typical.reach)}{num("target_engagement", "Max cost per engagement ($)", "any", typical.engagement)}</> : num("target_cost", "Max cost per message ($)", "any", typical.messages)}
          {(f.goal === "bookings" || f.goal === "orders") && num("result_rate", f.goal === "orders" ? "Messages that become orders (%)" : "Messages that come and book (%)")}
          {num("test_budget", "Test per video ($)")}{num("visit_budget", "Visit campaign ($)")}{num("sales_budget", "Website sales campaign ($)")}
          <label className="f">Weekly review day<select value={f.review_day} onChange={(e) => set("review_day", Number(e.target.value))}>{DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</select></label>
        </div>
        <div className="acts" style={{ justifyContent: "flex-start", marginTop: 14 }}>
          <button className="btn pri" onClick={save} disabled={pending}>{pending ? "Saving…" : isNew ? "Start this plan" : "Save changes"}</button>
          {msg && <span className={`msg ${msg.ok ? "" : "err"}`} style={{ margin: "auto 0" }} dir="auto">{msg.text}</span>}
        </div>
      </div>

      <div className="panel">
        <h3>Budget split</h3>
        {!valid ? <div className="sub">Enter the budget and dates</div> : parts.map(([t, v, note]) => (
          <div className="sp" key={t}>
            <div><b>{t}</b><b>${v.toLocaleString("en-US")}</b></div>
            <div className="bar"><i style={{ width: `${budget ? (v / budget) * 100 : 0}%` }} /></div>
            {note && <p>{note}</p>}
          </div>
        ))}
        {valid && videos > a.tested && <div className="fnd warn" style={{ marginTop: 8 }}><div className="ar" dir="rtl">الميزانية تكفي لاختبار {a.tested} فقط من {videos} فيديوهات. اختر الأقوى للتمويل.</div></div>}
      </div>
    </div>
  );
}
