import Link from "next/link";
import { createServerSupabase } from "@/lib/supabase/server";
import { addDays, diffDays, minDate, todayStr } from "@/lib/dates";
import { resolveGoal } from "@/lib/auto-goal";
import { cprValue, TYPE_LABEL } from "@/lib/results";
import { loadCampaigns } from "@/lib/campaigns";
import { loadClientModel, loadModels } from "@/lib/plan-data";
import { aggregate, choiceText, clientTasks, followStep, outcomeOf, reportText, stepHref, usd, suggestBudgets, dm, type BudgetItem, type Model, type Past } from "@/lib/plan";
import ClientSteps from "@/components/ClientSteps";
import PerformanceBar from "@/components/PerformanceBar";
import SpendPanel from "@/components/SpendPanel";
import CampaignList from "@/components/CampaignList";
import AiPanel from "@/components/AiPanel";
import { AdsJudge, ReviewForm } from "@/components/DecideStep";
import ReportStep from "@/components/ReportStep";

export const dynamic = "force-dynamic";
const money = (n: number) => "$" + n.toLocaleString("en-US", { maximumFractionDigits: Math.abs(n) < 100 ? 2 : 0 });
const costText = (t: string, v: number | null) => (v === null ? "—" : "$" + (v < 0.001 ? v.toFixed(4) : v < 0.01 ? v.toFixed(3) : v.toFixed(2)) + (t === "reach" ? " /1K" : ""));
const Change = ({ v, goodUp }: { v: number | null; goodUp?: boolean }) => v === null ? null
  : <b style={{ color: Math.abs(v) < 0.05 ? "var(--t3)" : v > 0 === !!goodUp ? "var(--green)" : "var(--red)" }}>{v > 0 ? "▲" : "▼"} {Math.round(Math.abs(v) * 100)}%</b>;

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Following one client: Track (money and campaigns), Decide, Report. Its details and plan are on the client page. */
export default async function PerformancePage({ searchParams }: { searchParams: { client?: string; step?: string; period?: string } }) {
  const sb = createServerSupabase();
  const { data } = await sb.from("clients").select("id,name,alert_limits,contact_channel,contact_handle").order("name");
  const clients = (data as any[]) || [], c = clients.find((x) => x.id === searchParams.client);
  if (!c) return <AllClients sb={sb} />;

  const [x, { data: acct }] = await Promise.all([loadClientModel(sb, c.id), sb.from("insights_range").select("date_from,date_to,spend").eq("level", "account").eq("entity_id", c.id).order("date_from", { ascending: false }).order("date_to", { ascending: false })]);
  if (!x) return <AllClients sb={sb} />;
  const { m, past, ready } = x;
  const archive: { from: string; to: string; spend: number }[] = [];
  for (const r of (acct as any[]) || []) if (r.date_from !== m.start && !archive.some((a) => a.from === r.date_from)) archive.push({ from: r.date_from, to: r.date_to, spend: Number(r.spend) || 0 });
  const old = DAY.test(searchParams.period || "") ? archive.find((a) => a.from === searchParams.period) : undefined;
  const bar = <PerformanceBar key={c.id + (old?.from || "")} clients={clients.map((k) => ({ id: k.id, name: k.name }))} id={c.id} periods={archive} period={old?.from || ""} />;
  const title = (sub: string) => <div className="topbar" style={{ marginBottom: 14 }}><div><div className="h1">{c.name}</div><div className="sub">{sub}</div></div>{bar}</div>;

  if (old) {
    // an earlier period: what its campaigns did, and the report saved for it
    const [cs, { data: rep }] = await Promise.all([loadCampaigns(sb, c, old.from, old.to, minDate(old.to, todayStr()), true), sb.from("client_reports").select("body").eq("client_id", c.id).eq("period_start", old.from).maybeSingle()]);
    return (
      <>
        {title(`${old.from} → ${old.to} · Earlier period · ${money(old.spend)} spent`)}
        <CampaignList key={old.from} clientId={c.id} campaigns={cs.campaigns} adsets={cs.adsets} daily={cs.daily} alloc={null} from={old.from} to={old.to} today={todayStr()} editable={false} />
        {(rep as any)?.body && <div className="panel" style={{ marginTop: 14 }}><h3>Saved report</h3><div className="rep" dir="rtl">{(rep as any).body}</div></div>}
      </>
    );
  }
  const step = (["track", "decide", "report"] as const).find((k) => k === searchParams.step) || followStep(m);
  return (
    <>
      {title(m.noPeriod ? "No period set" : `${m.start} → ${m.end}${m.ended ? " · Ended" : m.future ? " · Not started" : ` · Day ${m.dayNo} of ${m.len}`}`)}
      <ClientSteps id={c.id} on={step} notes={{ track: m.ended ? "Ended" : m.noPeriod ? "" : `Day ${m.dayNo}`, decide: m.ended || m.noPeriod ? "" : m.review?.choice ? "Done" : m.verdict.fresh ? `From ${dm(addDays(m.start, 3))}` : m.due === m.today ? "Today" : "Weekly", report: m.report ? "Saved" : m.ended ? "Needed" : "End of period" }} />
      {!ready && <div className="fnd bad" style={{ marginBottom: 14 }}><b>Run sql/030_plans.sql in Supabase</b></div>}
      {step === "track" ? <TrackPart m={m} sb={sb} data={await loadCampaigns(sb, c, m.noPeriod ? null : m.start, m.noPeriod ? null : m.end, m.today, false)} /> : step === "decide" ? <DecidePart m={m} budgets={await loadBudgets(sb, m)} /> : <ReportPart m={m} past={past} c={c} />}
    </>
  );
}

/** Daily budgets of the running ad sets (or of the campaign when it holds the budget), with what each should become */
async function loadBudgets(sb: ReturnType<typeof createServerSupabase>, m: Model): Promise<BudgetItem[]> {
  if (!["cut", "scale"].includes(m.verdict.k) || m.left <= 0 || m.allowed <= 0) return [];
  const [{ data: ks }, { data: ss }] = await Promise.all([
    sb.from("campaigns").select("id,name,type,effective_status,stop_time,daily_budget").eq("client_id", m.c.id).eq("type", m.prim),
    sb.from("ad_sets").select("id,campaign_id,name,effective_status,end_time,daily_budget").eq("client_id", m.c.id),
  ]);
  const on = (x: any, end: string | null) => x.effective_status === "ACTIVE" && !(end && Date.parse(end) <= Date.now());
  const camps = ((ks as any[]) || []).filter((k) => on(k, k.stop_time)), ids = new Set(camps.map((k) => k.id));
  const items = [...camps, ...((ss as any[]) || []).filter((s) => ids.has(s.campaign_id) && on(s, s.end_time))].filter((x) => Number(x.daily_budget) > 0);
  if (!items.length) return [];
  const { data: rg } = await sb.from("insights_range").select("entity_id,spend,results").eq("date_from", m.start).in("entity_id", items.map((x) => x.id)).order("date_to", { ascending: false }).order("synced_at", { ascending: false }).limit(1000);
  const list = items.map((x) => { const r = ((rg as any[]) || []).find((q) => q.entity_id === x.id); return { id: x.id, name: x.name as string, now: Number(x.daily_budget), cost: r ? cprValue(m.prim, Number(r.spend), Number(r.results)) : null, spend: Number(r?.spend) || 0 }; }).filter((x) => x.spend > 0);
  if (!list.length) return [];
  // what the other campaign types will still take from the budget
  const other = m.rateParts.filter((p) => p.t !== m.prim).reduce((s, p) => s + p.ahead, 0) / m.left, sum = list.reduce((s, x) => s + x.now, 0), room = Math.max(1, Math.floor(m.allowed - other));
  const total = m.verdict.k === "cut" ? room : Math.min(Math.floor(sum * 1.2), room);
  if (m.verdict.k === "cut" ? total >= sum : total <= sum) return [];
  return suggestBudgets(list.sort((a, b) => (b.cost ?? 1e9) - (a.cost ?? 1e9)), total);
}

/** No client picked yet: who to follow, the week's open decisions first */
async function AllClients({ sb }: { sb: ReturnType<typeof createServerSupabase> }) {
  const { models } = await loadModels(sb);
  const rank = { red: 0, amber: 1, green: 2 } as const, wait = (m: Model) => !m.ended && !m.noPeriod && !m.verdict.fresh && !m.review?.choice && m.due === m.today;
  // the same first task as on Overview; the plan itself belongs to the client page
  const view = (m: Model) => { const t = clientTasks(m).find((x) => x.step !== "plan"); return { title: t?.title || (m.ended ? "Report saved" : m.verdict.title), step: t?.step || followStep(m), light: t?.tone === "bad" ? "red" as const : m.light }; };
  const list = [...models].sort((a, b) => Number(a.ended || a.noPeriod) - Number(b.ended || b.noPeriod) || Number(wait(b)) - Number(wait(a)) || rank[view(a).light] - rank[view(b).light] || b.budget - a.budget);
  return (
    <>
      <div className="topbar" style={{ marginBottom: 14 }}><div><div className="h1">Performance</div><div className="sub">Choose a client</div></div></div>
      {list.length === 0 ? <div className="panel empty"><b>No clients yet</b><Link href="/clients" style={{ color: "var(--blue2)" }}>Add your first client</Link></div> : (
        <div className="panel pl2">
          {list.map((m) => { const v = view(m); return (
            <Link key={m.c.id} href={`/performance?client=${m.c.id}&step=${v.step}`}>
              <b><i className={`lt ${v.light}`} />{m.c.name}</b><span>{v.title}</span>
              <small>{m.noPeriod ? "No period" : m.ended ? "Ended" : `Day ${m.dayNo} of ${m.len}`}</small>
              {m.ended || m.noPeriod ? <i /> : m.review?.choice ? <span className="chip sm ok">Reviewed</span> : wait(m) ? <span className="chip sm warn">Review today</span> : <i />}
            </Link>
          ); })}
        </div>
      )}
    </>
  );
}

function Kpis({ m }: { m: Model }) {
  return (
    <div className="kpis k4">
      <div className="kpi"><div className="l">Spent</div><div className="v">{money(m.spent)} <small>/ {money(m.budget)}</small></div><div className="bar"><i style={{ width: `${m.budget ? Math.min(100, (m.spent / m.budget) * 100) : 0}%` }} /></div></div>
      <div className="kpi"><div className="l">{m.ended ? "Left unspent" : "Can spend per day"}</div><div className="v">{money(Math.max(0, m.ended ? m.budget - m.spent : m.allowed))}</div><div className="n">{m.ended ? "" : `Last 7 days: ${money(m.rate)} a day`}</div></div>
      <div className="kpi"><div className="l">{TYPE_LABEL[m.prim]}</div><div className="v">{Math.round(m.primTotal.results).toLocaleString("en-US")}</div><div className="n">This period</div></div>
      <div className="kpi"><div className="l">Cost</div><div className="v" style={m.target && m.primTotal.cost !== null && m.primTotal.cost > m.target * 1.1 ? { color: "var(--red)" } : undefined}>{costText(m.prim, m.primTotal.cost)}</div><div className="n">{m.target ? `Target ${costText(m.prim, m.target)}` : "No target"}</div></div>
    </div>
  );
}

async function TrackPart({ m, sb, data }: { m: Model; sb: ReturnType<typeof createServerSupabase>; data: Awaited<ReturnType<typeof loadCampaigns>> }) {
  // budget still reserved by running campaigns
  const { data: camps } = await sb.from("campaigns").select("id,type,effective_status,stop_time").eq("client_id", m.c.id);
  const on = ((camps as any[]) || []).filter((k) => k.effective_status === "ACTIVE" && !(k.stop_time && Date.parse(k.stop_time) <= Date.now()));
  const ids = on.map((k) => k.id);
  const [{ data: rg }, { data: goals }] = ids.length ? await Promise.all([
    sb.from("insights_range").select("entity_id,spend,auto_budget").eq("level", "campaign").eq("date_from", m.start).in("entity_id", ids).order("synced_at", { ascending: false }).limit(1000),
    sb.from("campaign_goals").select("campaign_id,budget,target").eq("period_start", m.start).in("campaign_id", ids),
  ]) : [{ data: [] as any[] }, { data: [] as any[] }];
  const reserved = m.ended ? 0 : on.reduce((s, k) => {
    const r = ((rg as any[]) || []).find((q) => q.entity_id === k.id);
    const g = resolveGoal(((goals as any[]) || []).find((q) => q.campaign_id === k.id), r?.auto_budget, k.type, null);
    return s + Math.max(0, (g.budget || 0) - (Number(r?.spend) || 0));
  }, 0);
  const free = m.budget - m.spent - reserved;

  const days: number[] = [], perDay: { day: string; spend: number }[] = []; let acc = 0;
  for (let d = m.start; d <= m.end && d <= m.today; d = addDays(d, 1)) { const v = aggregate(m.c.daily, d, d).spend; acc += v; days.push(acc); perDay.push({ day: d, spend: v }); }
  const head = m.noPeriod ? "No period set" : m.future ? "Not started yet" : m.ended ? "Final spend" : m.pace === "over" ? "Spending too fast" : m.pace === "under" ? "Spending too slowly" : m.pace === "ok" ? "Spending on plan" : "First days";
  return (
    <>
      <Kpis m={m} />
      <div className="two">
        <div className="panel">
          <h3 style={{ fontSize: 18 }}>{head}</h3>
          {(m.pace === "over" || m.pace === "under") && <p className="ar" dir="rtl">بالمعدل الحالي تنتهي الفترة عند {usd(m.projected)}. {m.left > 0 && (m.allowed > 0 ? <>المناسب {usd(m.allowed)} يوميًا، والصرف الآن {usd(m.rate)}.</> : "الميزانية انتهت والحملات ما زالت تصرف.")}</p>}
          <SpendPanel total={days} daily={perDay} len={m.len} budget={m.budget} projected={m.ended || m.future || m.dayNo < 4 ? null : m.projected} tone={m.pace === "over" ? "bad" : "ok"} />
          {!m.ended && !m.noPeriod && m.budget > 0 && (reserved > 0 || free > 0) && <div className="sub" style={{ marginTop: 8 }}>Reserved in running campaigns {money(reserved)}{free >= 0 ? <> · <b style={{ color: "var(--text, inherit)" }}>Free for emergencies {money(free)}</b></> : ""}</div>}
          {reserved > 0 && free < 0 && <p className="ar" dir="rtl" style={{ color: "var(--red)" }}>ميزانيات الحملات في Meta أعلى من ميزانية العميل بـ {usd(-free)}.</p>}
        </div>
        <div style={{ display: "grid", gap: 14, gridTemplateColumns: "minmax(0,1fr)" }}>
        <div className="panel">
          <h3>Week by week</h3>
          {m.weeks.length ? (
            <table className="bt"><thead><tr><th>Week</th><th>Spend</th><th>{TYPE_LABEL[m.prim]}</th><th>Cost</th></tr></thead>
              <tbody>{m.weeks.map((w) => <tr key={w.i}><td>{w.from.slice(5)} → {w.to.slice(5)}{w.open && <span className="sm"> · open</span>}</td><td>{money(w.all)}</td><td>{m.prim === "reach" ? "—" : Math.round(w.results).toLocaleString("en-US")}</td><td>{costText(m.prim, w.cost)} <span className="wc"><Change v={w.change} /></span></td></tr>)}</tbody></table>
          ) : <div className="sub">Starts after the first full day</div>}
        </div>
        <div className="panel">
          <h3>Fixed points</h3>
          {m.points.map((k) => (
            <div className="pt" key={k.n}><b>Day {k.n}<small>{k.day.slice(5)}</small></b><span dir="rtl" className="ar">{k.text}{k.spent !== null && <small dir="ltr">Spent {money(k.spent)} · plan {money(k.planned)}</small>}</span>
              <span className={`chip sm ${k.day === m.today ? "warn" : "mute"}`}>{k.day === m.today ? "Today" : k.day < m.today ? "Date passed" : "Next"}</span></div>
          ))}
        </div>
        </div>
      </div>
      <CampaignList key={m.start} clientId={m.c.id} campaigns={data.campaigns} adsets={data.adsets} daily={data.daily} alloc={m.plan?.alloc || null} from={m.start} to={m.end} today={m.today} editable={!m.noPeriod} />
      {!m.plan && !m.ended && <div className="sub" style={{ margin: "-4px 0 14px" }}>No plan to compare with. <Link href={stepHref(m.c.id, "plan")} style={{ color: "var(--blue2)", fontWeight: 600 }}>Enter the plan</Link></div>}
    </>
  );
}

const DAY_AR = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];

function DecidePart({ m, budgets }: { m: Model; budgets: BudgetItem[] }) {
  const v = m.verdict, tone = v.k === "wait" ? "" : m.light === "red" ? "bad" : m.light === "amber" ? "warn" : "ok", L = m.lastReview;
  const eff = L?.cost && m.cur.cost ? m.cur.cost / Number(L.cost) - 1 : null, log = m.reviews.filter((r) => r.choice && r.due >= m.start), idle = m.ended || m.noPeriod,
    ask = m.review?.bookings != null ? { from: m.review.from_day, to: m.review.to_day } : { from: m.rateFrom, to: m.ref };
  const ST = { bad: "Problem", warn: "Weak", ok: "Healthy", none: "No data" } as const;
  return (
    <>
      <div className="panel dc">
        <div className="fs hd"><div><h2>{v.title}</h2></div><span className={`chip sm ${tone || "mute"}`}>{v.k === "wait" ? "Wait" : idle ? "Status" : tone === "bad" ? "Problem" : tone === "warn" ? "Needs action" : "Healthy"}</span></div>
        <div className={v.nums ? "bd" : ""}>
        {v.nums && <div>{v.nums.map(([l, x, n]) => <div className="fs" key={l}><div><b>{l}</b>{n && <small>{n}</small>}</div><span>{x}</span></div>)}</div>}
        <div className="say ar" dir="rtl">{v.short || v.why}<b>{v.act}</b></div>
        </div>
        {!idle && !v.fresh && <div className="ft" dir="rtl">
          {v.nums && <span>{["reply", "need"].includes(v.k) ? (m.hasOrders ? <>الأرقام من بداية الفترة {dm(m.start)} حتى اليوم، مثل صفحة CRM.</> : <>الأرقام من {dm(ask.from)} إلى {dm(ask.to)}.</>) : <>الأرقام من {dm(m.rateFrom)} إلى {dm(m.ref)}.</>}</span>}
          <span>{m.review?.choice ? <>حفظت قرار هذا الأسبوع: <bdi>{choiceText(m.review.choice)}</bdi>. المراجعة القادمة {DAY_AR[m.reviewDay]} {dm(m.nextDue)}.</>
            : m.due === m.today && !m.early ? <>المراجعة اليوم.</>
            : !m.early ? <>لم تحفظ قرار {DAY_AR[m.reviewDay]} {dm(m.due)} بعد. المراجعة القادمة {dm(m.nextDue)}.</>
            : <>أول مراجعة {DAY_AR[m.reviewDay]} {dm(m.nextDue)}.</>}</span>
          {L && <span>آخر قرار ({dm(L.due)}): <bdi>{choiceText(L.choice)}</bdi>{eff === null ? "." : Math.abs(eff) <= 0.05 ? "، والتكلفة لم تتغير بعده." : <>، والتكلفة بعده {eff < 0 ? "انخفضت" : "ارتفعت"} <bdi>{Math.round(Math.abs(eff) * 100)}%</bdi>.</>}</span>}
        </div>}
      </div>
      {budgets.some((b) => b.next !== b.now) && (
        <div className="panel" style={{ marginBottom: 14 }}>
          <div className="hrow"><h3>Suggested daily budgets</h3><small style={{ color: "var(--t2)" }}>Change them in Meta yourself</small></div>
          <div style={{ overflowX: "auto" }}><table className="bt"><thead><tr><th>Ad set</th><th>Cost</th><th>Now</th><th>New</th></tr></thead>
            <tbody>
              {budgets.map((b) => <tr key={b.id}><td dir="auto">{b.name}</td><td>{costText(m.prim, b.cost)}</td><td>{money(b.now)}</td><td>{b.next === b.now ? <span style={{ color: "var(--t2)" }}>No change</span> : <b style={{ color: b.next < b.now ? "var(--red)" : "var(--green)" }}>{money(b.next)}</b>}</td></tr>)}
              <tr><td><b>Total a day</b></td><td /><td><b>{money(budgets.reduce((s, b) => s + b.now, 0))}</b></td><td><b>{money(budgets.reduce((s, b) => s + b.next, 0))}</b></td></tr>
            </tbody></table></div>
        </div>
      )}
      <div className="two">
        <div className="panel">
          <h3>Where is the problem?</h3>
          <div className="sub">{dm(m.rateFrom)} → {dm(m.ref)}{m.compare ? ", against the days before in this period" : ". The comparison starts in the second week"}</div>
          {m.funnel.map((f) => (
            <div className={`fs ${f.state}`} key={f.key}>
              <div><b>{f.title}</b><small>{f.sub}</small></div>
              <span>{f.value === null ? "—" : f.money ? "$" + f.value.toFixed(2) : (f.value * 100).toFixed(f.value < 0.1 ? 1 : 0) + "%"} {f.goal ? <small>goal {Math.round(f.goal * 100)}%</small> : <Change v={f.change} goodUp={f.goodUp} />}</span>
              <span className={`chip sm ${f.state === "none" ? "mute" : f.state}`}>{v.fresh ? "Wait" : ST[f.state]}</span>
              {(f.state === "bad" || f.state === "warn") && <p className="ar" dir="rtl">{f.fix}</p>}
            </div>
          ))}
        </div>
        <div className="col">
          {idle ? null : <ReviewForm key={m.due} clientId={m.c.id} ask={m.prim === "messages" && !m.hasOrders && m.plan?.goal !== "messages" && m.start <= m.ref ? { store: m.sale === "order", msgs: m.msgs7, goal: m.resultRate, from: dm(ask.from), to: dm(ask.to) } : null} initial={{ bookings: m.review?.bookings != null ? String(m.review.bookings) : "", choice: m.review?.choice || "", reason: m.review?.reason || "" }} />}
          {!m.noPeriod && <AdsJudge clientId={m.c.id} target={m.target} type={m.prim} />}
        </div>
      </div>
      {!m.noPeriod && <AiPanel key={m.c.id + m.start} clientId={m.c.id} periodStart={m.start} />}
      {log.length > 0 && <div className="panel" style={{ marginTop: 14 }}><h3>Decision log</h3>{log.slice(0, 12).map((r) => <div className="pt" key={r.due}><b>{r.due.slice(5)}</b><span><b>{choiceText(r.choice)}</b>{r.reason && <small dir="auto">{r.reason}</small>}<small>{Math.round(Number(r.msgs)).toLocaleString("en-US")} results · {costText(m.prim, r.cost === null ? null : Number(r.cost))}{r.bookings !== null ? ` · ${r.bookings} ${m.sale === "order" ? "orders" : "bookings"}` : ""}</small></span></div>)}</div>}
    </>
  );
}

function ReportPart({ m, past, c }: { m: Model; past: Past[]; c: any }) {
  if (m.noPeriod || m.future) return <div className="panel empty"><b>No period to report yet</b></div>;
  const o = outcomeOf(m);
  const rows = [{ from: m.start, to: m.ended ? m.end : m.today, spend: m.spent, results: m.primTotal.results, cost: m.primTotal.cost }, ...past];
  const phone = c.contact_channel === "whatsapp" ? String(c.contact_handle || "").replace(/\D/g, "") : "";
  return (
    <div className="two">
      <div className="col">
        <div className={`vd ${o.state === "bad" ? "bad" : o.state === "part" ? "warn" : "ok"}`}>
          <small>{m.ended ? "Period result" : "Result so far"}</small><h2>{o.title}</h2>
          {o.checks.map((k) => <div className="cx" key={k.t}><span className={`chip sm ${k.ok === null ? "mute" : k.ok ? "ok" : "bad"}`}>{k.ok === null ? "Missing" : k.ok ? "Met" : "Missed"}</span><span><b>{k.t}</b><small>{k.d}</small></span></div>)}
        </div>
        <div className="panel">
          <h3>Periods compared</h3>
          <table className="bt"><thead><tr><th>Period</th><th>Spend</th><th>{TYPE_LABEL[m.prim]}</th><th>Cost</th></tr></thead>
            <tbody>{rows.map((r, i) => <tr key={r.from}><td>{r.from.slice(5)} → {r.to.slice(5)}{i === 0 && <span className="sm"> · {m.ended ? "this" : "so far"}</span>}</td><td>{money(r.spend)}</td><td>{Math.round(r.results).toLocaleString("en-US")}</td><td>{costText(m.prim, r.cost)}</td></tr>)}</tbody></table>
          {!past.length && <div className="sub" style={{ marginTop: 8 }}>No earlier period saved</div>}
        </div>
        {m.ended && <Link className="btn pri" style={{ justifyContent: "center" }} href={stepHref(m.c.id, "plan")}>Start the next period</Link>}
      </div>
      <ReportStep clientId={m.c.id} text={reportText(m, past, false)} internal={reportText(m, past, true)} initialNote={m.report?.note || ""} saved={m.report ? m.report.updated_at.slice(0, 10) : ""} ended={m.ended} whatsapp={phone.length >= 8 ? phone : ""} />
    </div>
  );
}
