// Plan -> Track -> Decide -> Report: calculations only (no database, no UI). Used by the pages, the Telegram brief and the forms.
import { addDays, diffDays, maxDate, minDate } from "./dates";
import { cprValue, TYPE_LABEL, type CampaignType } from "./results";

export type GoalKind = "bookings" | "orders" | "messages" | "awareness";
export type Alloc = { messages: number; engagement: number; reach: number; visit: number; sales?: number; tested: number };
export type PlanInput = { period_start: string; period_end: string; budget: number; videos: number; posts: number; test_budget: number; reach: boolean; visit_budget: number; sales_budget?: number; goal?: GoalKind };
export type Plan = PlanInput & { id: string; client_id: string; target_cost: number | null; result_rate: number | null; review_day: number; goal: GoalKind; alloc: Alloc };
export type Review = { client_id: string; due: string; from_day: string; to_day: string; msgs: number; spend: number; cost: number | null; bookings: number | null; attended: number | null; choice: string | null; reason: string | null; verdict: string | null };
export type Report = { client_id: string; period_start: string; period_end: string; outcome: string | null; note: string | null; body: string; updated_at: string };
export type Daily = { id?: string; type: CampaignType; day: string; spend: number; results: number; impressions: number; clicks: number };
export type TypeTotal = { spend: number; results: number };
export type PlanClient = { camps?: Record<string, { on: boolean; stop: string | null }>;
  id: string; name: string; period_start: string | null; period_end: string | null; budget: number; account_status: string | null;
  alert_limits: Record<string, number> | null; run_posts: boolean; priority?: boolean;
  daily: Daily[]; orders: { day: string; n: number }[];
};

export const TYPE_AR: Record<CampaignType, string> = { messages: "رسائل", reach: "وصول", visit: "زيارات", engagement: "تفاعل", leads: "نماذج", thruplay: "مشاهدات فيديو", sales: "مشتريات الموقع", msg_sales: "مشتريات عبر الرسائل", other: "أخرى" };
export const GOALS: [GoalKind, string][] = [["bookings", "Bookings"], ["orders", "Orders"], ["messages", "Messages only"], ["awareness", "Awareness & engagement"]];
export const DAY_AR = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
export const CHOICES: { k: string; t: string; ar: string }[] = [
  { k: "scale", t: "Raise budget 20%", ar: "رفع الميزانية 20%" }, { k: "cut", t: "Cut daily spend", ar: "خفض الصرف اليومي" }, { k: "reply", t: "Review replies", ar: "مراجعة الردود" },
  { k: "creative", t: "Change video or audience", ar: "تغيير الفيديو أو الجمهور" }, { k: "hold", t: "No change", ar: "لا تغيير" }, { k: "stop_ad", t: "Stop a losing ad", ar: "إيقاف إعلان خاسر" },
];
export const choiceText = (k: string | null | undefined) => CHOICES.find((x) => x.k === k)?.t || k || "";
const choiceAr = (k: string | null | undefined) => CHOICES.find((x) => x.k === k)?.ar || k || "";

/** Ad account states that stop delivery */
export const ACCOUNT_STOP: Record<string, string> = {
  unsettled: "على الحساب دفعة غير مسددة", disabled: "الحساب معطّل من Meta", closed: "الحساب مغلق",
  pending_settlement: "الحساب ينتظر التسوية", pending_review: "الحساب قيد المراجعة", pending_closure: "الحساب قيد الإغلاق",
};

// numbers inside Arabic text keep their own direction
export const ltr = (t: string) => "\u2066" + t + "\u2069";
export const usd = (n: number | null | undefined) => (n === null || n === undefined || !isFinite(n) ? "—" : ltr("$" + (n === 0 ? "0" : Math.abs(n) < 0.001 ? n.toFixed(4) : Math.abs(n) < 0.01 ? n.toFixed(3) : Math.abs(n) < 100 ? n.toFixed(2).replace(/\.00$/, "") : Math.round(n).toLocaleString("en-US"))));
export const int = (n: number | null | undefined) => (n === null || n === undefined ? "—" : ltr(Math.round(n).toLocaleString("en-US")));
export const pctText = (x: number | null | undefined) => (x === null || x === undefined ? "—" : ltr((x * 100).toFixed(Math.abs(x) < 0.1 ? 1 : 0) + "%"));
export const dm = (d: string) => ltr(`${+d.slice(8, 10)}/${+d.slice(5, 7)}`);
/** "3 أيام", "15 يومًا" */
export const daysAr = (n: number) => (n === 1 ? "يوم واحد" : n === 2 ? "يومان" : n <= 10 ? `${int(n)} أيام` : `${int(n)} يومًا`);
export const dow = (d: string) => new Date(d + "T00:00:00Z").getUTCDay();

const sum = <T,>(a: T[], f: (x: T) => number) => a.reduce((s, x) => s + (f(x) || 0), 0);
const ch = (a: number | null, b: number | null) => (a === null || !b ? null : a / b - 1);

/**
 * Engagement = videos × test budget (max 25%); reach = 10% only with a reason; messages get the rest.
 * Awareness goal (a new client): reach 40%, profile visits 20% (or the typed amount), engagement the rest, no messages campaign.
 */
export function splitBudget(p: Pick<PlanInput, "budget" | "videos" | "test_budget" | "reach" | "visit_budget" | "sales_budget" | "goal">): Alloc {
  // website sales come off the top, the rest is split as usual
  const all = Math.max(0, Number(p.budget) || 0), sales = Math.round(Math.min(Math.max(0, Number(p.sales_budget) || 0), all)), b = all - sales, per = Number(p.test_budget) > 0 ? Number(p.test_budget) : 15, v = Math.max(0, Number(p.videos) || 0);
  if (p.goal === "awareness") {
    const typed = Number(p.visit_budget) || 0, reach = Math.round(b * 0.4), visit = Math.round(typed > 0 ? Math.min(typed, b - reach) : b * 0.2), engagement = Math.max(0, Math.round(b) - reach - visit);
    return { messages: 0, engagement, reach, visit, sales, tested: Math.min(v, Math.floor(engagement / per + 0.001)) };
  }
  const engagement = Math.round(Math.min(v * per, b * 0.25)), reach = p.reach ? Math.round(b * 0.1) : 0;
  const visit = Math.round(Math.min(Math.max(0, Number(p.visit_budget) || 0), Math.max(0, b - engagement - reach)));
  return { messages: Math.max(0, Math.round(b) - engagement - reach - visit), engagement, reach, visit, sales, tested: Math.min(v, Math.floor(engagement / per + 0.001)) };
}

/** Fixed points of a period: day 7, the middle, 5 days before the end, the last day */
export function checkpoints(start: string, end: string): { n: number; text: string; day: string; share: number }[] {
  const len = diffDays(start, end) + 1;
  const all: [number, string][] = [[7, "هل يسير الصرف حسب الخطة؟"], [Math.round(len / 2), "حدّد الفيديو الرابح وأوقف الخاسر"], [len - 5, "اتفق مع العميل على ميزانية الفترة القادمة"], [len, "اكتب التقرير وقارن بالفترة السابقة"]];
  return all.filter((x, i) => x[0] > 0 && x[0] <= len && (i === 0 || x[0] > all[i - 1][0])).map(([n, text]) => ({ n, text, day: addDays(start, n - 1), share: n / len }));
}

export type Agg = { spend: number; results: number; cost: number | null; cpm: number | null; ctr: number | null; conv: number | null };
export function aggregate(rows: Daily[], from: string, to: string, type?: CampaignType): Agg {
  const r = rows.filter((x) => x.day >= from && x.day <= to && (!type || x.type === type));
  const spend = sum(r, (x) => x.spend), results = sum(r, (x) => x.results), imp = sum(r, (x) => x.impressions), clk = sum(r, (x) => x.clicks);
  return { spend, results, cost: type ? cprValue(type, spend, results) : null, cpm: imp ? (spend / imp) * 1000 : null, ctr: imp ? clk / imp : null, conv: clk ? results / clk : null };
}

export type FunnelStep = { key: "cpm" | "ctr" | "conv" | "rate" | "show"; title: string; ar: string; sub: string; value: number | null; money?: boolean; change: number | null; goodUp?: boolean; goal?: number; state: "bad" | "warn" | "ok" | "none"; fix: string };
/** One number of the decision: label, value, a small note */
export type Num = [string, string, string?];
export type Verdict = { k: "stop" | "end" | "future" | "wait" | "creative" | "audience" | "offer" | "need" | "reply" | "scale" | "cut" | "hold"; title: string; why: string; act: string; short?: string; nums?: Num[]; fresh?: boolean };
export type Week = Agg & { i: number; from: string; to: string; open: boolean; all: number; change: number | null };
export type Pace = "over" | "under" | "ok" | null;

/** Spend a day of one campaign type: until the period ends it adds `ahead`; `ends` is set when it stops by itself */
export type RatePart = { t: CampaignType; perDay: number; ahead: number; ends: string | null };
export type BudgetItem = { id: string; name: string; now: number; cost: number | null; next: number };

/** New daily budgets that add up to `total`: cuts start with the most expensive, raises with the cheapest. Whole dollars. */
export function suggestBudgets(items: Omit<BudgetItem, "next">[], total: number): BudgetItem[] {
  const out = items.map((x) => ({ ...x, next: x.now })), sumNow = sum(out, (x) => x.now);
  let need = Math.round(Math.abs(sumNow - total));
  const down = total < sumNow, dear = [...out].sort((a, b) => (b.cost ?? Infinity) - (a.cost ?? Infinity));
  if (down) for (const cap of [0.4, 0.7]) for (const x of dear) { const c = Math.min(need, Math.max(0, Math.floor(x.now * cap) - (x.now - x.next))); x.next -= c; need -= c; }
  else for (const x of dear.reverse()) { if (x.cost === null) continue; const c = Math.min(need, Math.max(1, Math.round(x.now * 0.2))); x.next += c; need -= c; }
  return out;
}

export type Model = {
  c: PlanClient; plan: Plan | null; start: string; end: string; budget: number; noPeriod: boolean; len: number; dayNo: number; left: number; ended: boolean; future: boolean;
  today: string; ref: string; rateFrom: string; rateParts: RatePart[]; spent: number; rate: number; projected: number; allowed: number; pace: Pace;
  prim: CampaignType; primTotal: TypeTotal & { cost: number | null }; byType: Partial<Record<CampaignType, TypeTotal>>; target: number | null; baseline: number | null;
  cur: Agg; prev: Agg; sale: "visit" | "order"; hasOrders: boolean; results7: number | null; msgs7: number; resultRate: number; ownRate: number | null;
  compare: boolean; nextDue: string; early: boolean; reviewDay: number; due: string; review: Review | null; lastReview: Review | null; reviews: Review[]; report: Report | null;
  points: { n: number; text: string; day: string; share: number; spent: number | null; planned: number }[];
  weeks: Week[]; funnel: FunnelStep[]; verdict: Verdict; light: "red" | "amber" | "green";
};

/** What the running campaigns spend a day, and what they will spend until the period ends.
    A campaign that is stopped or has reached its end date adds nothing, and one that ends earlier counts only until then. */
function runRate(c: PlanClient, from: string, ref: string, left: number): { rate: number; ahead: number; parts: RatePart[] } {
  const by = new Map<string, Daily[]>();
  for (const r of c.daily) if (r.day >= from && r.day <= ref && r.spend > 0) { const k = r.id || r.type, a = by.get(k); if (a) a.push(r); else by.set(k, [r]); }
  let rate = 0, ahead = 0; const parts: RatePart[] = [];
  for (const [id, rows] of by) {
    const days = rows.map((r) => r.day).sort(), k = c.camps?.[id];
    if (k && !k.on) continue;
    const stop = k?.stop && k.stop >= days[days.length - 1] ? k.stop : null; // spend after the end date: the saved date is old
    const live = stop ? Math.min(left, Math.max(0, diffDays(ref, stop))) : left;
    if (!live && left) continue;
    const perDay = sum(rows, (r) => r.spend) / (diffDays(days[0], ref) + 1);
    rate += perDay; ahead += perDay * live;
    const t = rows[rows.length - 1].type, p = parts.find((x) => x.t === t);
    if (p) { p.perDay += perDay; p.ahead += perDay * live; p.ends = p.ends && stop ? (p.ends > stop ? p.ends : stop) : null; } else parts.push({ t, perDay, ahead: perDay * live, ends: stop });
  }
  return { rate, ahead, parts: parts.sort((a, b) => b.perDay - a.perDay) };
}

export function buildModel(c: PlanClient, o: { plans: Plan[]; reviews: Review[]; reports: Report[]; today: string; index?: number; totals?: Partial<Record<CampaignType, TypeTotal>> }): Model {
  const { today } = o, yesterday = addDays(today, -1), rows = c.daily;
  const noPeriod = !c.period_start || !c.period_end;
  const start = c.period_start || addDays(today, -29), end = c.period_end || today, budget = Number(c.budget) || 0;
  const plan = o.plans.find((p) => p.client_id === c.id && p.period_start === start) || null;
  const len = diffDays(start, end) + 1, ended = end < today, future = start > today;
  const ref = minDate(yesterday, end), upTo = minDate(today, end); // ref = last complete day
  const dayNo = Math.min(len, Math.max(0, diffDays(start, today) + 1));
  const spentRef = aggregate(rows, start, ref).spend, left = Math.max(0, diffDays(ref, end));
  const rFrom = start > ref ? addDays(ref, -6) : maxDate(addDays(ref, -6), start);
  const { rate, ahead, parts: rateParts } = runRate(c, rFrom, ref, left);
  const projected = spentRef + ahead, allowed = left > 0 ? (budget - spentRef) / left : 0;
  const pace: Pace = ended || future || noPeriod || !budget || dayNo < 4 ? null : projected > budget * 1.08 ? "over" : projected < budget * 0.85 ? "under" : "ok";

  const types = Object.keys(TYPE_AR) as CampaignType[];
  const byType: Model["byType"] = {};
  for (const t of types) { const a = o.totals ? o.totals[t] : aggregate(rows, start, upTo, t); if (a && (a.spend > 0 || a.results > 0)) byType[t] = { spend: a.spend, results: a.results }; }
  const spent = o.totals ? sum(Object.values(byType) as TypeTotal[], (x) => x.spend) : aggregate(rows, start, upTo).spend;

  const recent = types.map((t) => ({ t, s: aggregate(rows, addDays(ref, -29), ref, t).spend }));
  const msg = recent.find((x) => x.t === "messages")!.s;
  const aware = plan?.goal === "awareness", sOf = (t: CampaignType) => recent.find((x) => x.t === t)!.s;
  const prim: CampaignType = aware ? (sOf("reach") > 0 && sOf("engagement") <= 0 ? "reach" : "engagement") : msg > 0 || !recent.some((x) => x.s > 0) ? "messages" : [...recent].sort((a, b) => b.s - a.s)[0].t;
  const pt = byType[prim] || { spend: 0, results: 0 };
  const before = aggregate(rows, addDays(start, -30), addDays(start, -1), prim), around = aggregate(rows, addDays(ref, -29), ref, prim);
  const baseline = before.results >= 20 ? before.cost : around.cost;
  const limit = Number(c.alert_limits?.[prim]) || null;
  const target = limit || (prim === "messages" && plan?.target_cost ? Number(plan.target_cost) : null) || baseline;
  // only days of this period: a new period is not judged on the one before it
  const cur = aggregate(rows, rFrom, ref, prim), prevFrom = maxDate(addDays(rFrom, -7), start);
  const compare = diffDays(prevFrom, rFrom) >= 3; // the week before counts only when it is inside this period too
  const prev = compare ? aggregate(rows, prevFrom, addDays(rFrom, -1), prim) : aggregate([], start, start, prim);

  const reviewDay = plan ? Number(plan.review_day) : (o.index || 0) % 5;
  // before the first review day of a period, a saved decision is kept under its first day
  const lastDue = addDays(today, -((dow(today) - reviewDay + 7) % 7)), nextDue = addDays(lastDue, 7), early = !noPeriod && lastDue < start, due = early ? start : lastDue;
  const reviews = o.reviews.filter((w) => w.client_id === c.id).sort((a, b) => (a.due < b.due ? 1 : -1));
  const review = reviews.find((w) => w.due === due) || null, lastReview = reviews.find((w) => w.due < due && w.due >= start && !!w.choice) || null;

  const ordersIn = (a: string, b: string) => sum(c.orders.filter((x) => x.day >= a && x.day <= b), (x) => x.n);
  // a service is booked by coming to the place (one number), a store sells through the page's messages
  const inCrm = ordersIn(addDays(ref, -29), ref) >= 10;
  const sale: Model["sale"] = plan?.goal === "orders" ? "order" : plan?.goal === "bookings" ? "visit" : inCrm ? "order" : "visit";
  const hasOrders = sale === "order" && inCrm; // counted by itself from the CRM page
  const logged = !hasOrders && review?.bookings != null;
  const results7 = logged ? Number(review!.bookings) : hasOrders ? ordersIn(start, upTo) : null;
  // a logged number belongs to its own days; CRM orders are counted from the start of the period until now, exactly as on the CRM page
  const msgs7 = logged ? Number(review!.msgs) || cur.results : hasOrders ? aggregate(rows, start, upTo, "messages").results : cur.results;
  const oldMsgs = aggregate(rows, addDays(ref, -66), addDays(ref, -7), "messages").results, oldOrders = ordersIn(addDays(ref, -66), addDays(ref, -7));
  const seen = oldMsgs >= 50 ? oldOrders / oldMsgs : 0;
  const ownRate = hasOrders && seen > 0 && seen <= 0.8 ? seen : null; // more orders than messages: they came from elsewhere, not a usable rate
  const resultRate = plan?.result_rate ? Number(plan.result_rate) / 100 : ownRate || 0.2;

  const points = noPeriod ? [] : checkpoints(start, end).map((k) => ({ ...k, spent: k.day <= today ? aggregate(rows, start, k.day).spend : null, planned: budget * k.share }));

  const weeks: Week[] = [];
  for (let s = start, i = 1; s <= ref; s = addDays(s, 7), i++) {
    const e = minDate(addDays(s, 6), end), a = aggregate(rows, s, minDate(e, ref), prim);
    weeks.push({ ...a, i, from: s, to: e, open: e > ref, all: aggregate(rows, s, minDate(e, ref)).spend, change: weeks.length ? ch(a.cost, weeks[weeks.length - 1].cost) : null });
  }

  const base = {
    c, plan, start, end, budget, noPeriod, len, dayNo, left, ended, future, today, ref, rateFrom: rFrom, rateParts, spent, rate, projected, allowed, pace,
    prim, primTotal: { ...pt, cost: cprValue(prim, pt.spend, pt.results) }, byType, target, baseline, cur, prev, sale, hasOrders, results7, msgs7, resultRate, ownRate,
    compare, nextDue, early, reviewDay, due, review, lastReview, reviews, report: o.reports.find((r) => r.client_id === c.id && r.period_start === start) || null,
    points, weeks,
  };
  const funnel = buildFunnel(base), verdict = decide(base, funnel);
  const k = verdict.k;
  const light: Model["light"] = k === "stop" ? "red" : verdict.fresh ? "green"
    : k === "creative" || k === "audience" || k === "offer" ? (target && cur.cost !== null && cur.cost > target * 1.3 ? "red" : "amber")
    : ["end", "reply", "need", "wait", "cut"].includes(k) || (pace && pace !== "ok") || c.account_status === "grace_period" || noPeriod ? "amber" : "green";
  return { ...base, funnel, verdict, light };
}

type Base = Omit<Model, "funnel" | "verdict" | "light">;

/** Where is the problem: each stage against last week, or against its goal */
function buildFunnel(m: Base): FunnelStep[] {
  const { cur, prev } = m;
  const st = (worse: number | null, warn: number, bad: number): FunnelStep["state"] => (worse === null ? "none" : worse >= bad ? "bad" : worse >= warn ? "warn" : "ok");
  const neg = (x: number | null) => (x === null ? null : -x);
  const cpm = ch(cur.cpm, prev.cpm), ctr = ch(cur.ctr, prev.ctr), conv = ch(cur.conv, prev.conv);
  const out: FunnelStep[] = [
    { key: "cpm", title: "Delivery", ar: "الظهور", sub: "Cost per 1,000 views", value: cur.cpm, money: true, change: cpm, state: st(cpm, 0.15, 0.3), fix: "المنافسة أو ضيق الجمهور رفعا السعر. وسّع العمر أو المنطقة، ثم راجع التكلفة بعد 3 أيام." },
    { key: "ctr", title: "Attraction", ar: "الجذب", sub: "Click rate", value: cur.ctr, change: ctr, goodUp: true, state: st(neg(ctr), 0.12, 0.25), fix: "الجمهور ملّ من الإعلان أو بدايته ضعيفة. أدخل فيديو جديدًا، أو بداية مختلفة لنفس الفيديو." },
  ];
  if (m.prim !== "messages") return out;
  // "Messages only" clients are not judged on what happens after the message
  const after = m.plan?.goal !== "messages";
  out.push({ key: "conv", title: "Conversation", ar: "المحادثة", sub: "Clicks that become messages", value: cur.conv, change: conv, goodUp: true, state: st(neg(conv), 0.12, 0.25), fix: "ينقرون ولا يراسلون. وضّح العرض والسعر، وراجع رسالة الترحيب والأسئلة الجاهزة." });
  if (!after) return out;
  const r = m.results7 !== null && m.msgs7 ? m.results7 / m.msgs7 : null, g = m.resultRate, store = m.sale === "order";
  out.push({ key: "rate", title: store ? "Orders" : "Bookings", ar: store ? "الطلب" : "الحجز", sub: r === null ? (store ? "Messages that become orders" : "Messages that come and book") : `${m.results7} ${store ? "orders" : "came and booked"}, from ${m.msgs7} messages`, value: r, change: null, goal: g, state: r === null || diffDays(m.start, m.ref) + 1 < 3 ? "none" : r < g * 0.8 ? "bad" : r < g ? "warn" : "ok", fix: store ? "الإعلان أدى دوره والخلل بعد الرسالة. افحص في آخر 20 محادثة: سرعة الرد، والسعر، وهل طُلب من الزبون إتمام الطلب." : "الإعلان أدى دوره والخلل بعد الرسالة. افحص في آخر 20 محادثة: سرعة الرد، والسعر، وهل أُعطي الشخص موعدًا وعنوانًا واضحين." });
  return out;
}

function decide(m: Base, funnel: FunnelStep[]): Verdict {
  const { cur, prev, target } = m, up = ch(cur.cost, prev.cost), st = String(m.c.account_status || "");
  const unit = m.prim === "messages" ? "الرسالة" : m.prim === "reach" ? "ألف وصول" : "النتيجة", p = (x: number) => ltr(Math.round(Math.abs(x) * 100) + "%");
  const price = m.prim === "messages" ? "Cost per message" : m.prim === "reach" ? "Cost per 1,000" : "Cost per result", tgt = target ? `target ${usd(target)}` : undefined;
  const costNum: Num = [price, usd(cur.cost), tgt], nowNum: Num = ["Daily spend now", usd(m.rate)], fitNum: Num = ["Daily spend that fits the budget", usd(Math.max(0, m.allowed))];
  if (m.ended && !m.noPeriod) return { k: "end", title: "Period ended", why: `انتهت في ${dm(m.end)}.${ACCOUNT_STOP[st] ? ` ${ACCOUNT_STOP[st]}.` : ""}`, act: m.plan?.goal === "awareness" ? "راجع التقرير. الجمهور صار يعرف العميل، فاجعل هدف الفترة القادمة رسائل أو حجوزات." : "راجع التقرير، ثم ابدأ خطة الفترة القادمة." };
  if (ACCOUNT_STOP[st]) return { k: "stop", title: "Ads stopped", why: ACCOUNT_STOP[st] + ".", act: "عالج الحساب في Meta أولًا. لا فائدة من تعديل الحملات قبل ذلك." };
  if (m.noPeriod) return { k: "end", title: "No period set", why: "لم تُحدد بداية ونهاية لهذا العميل.", act: "ابدأ من Plan." };
  if (m.future) return { k: "future", title: "Not started yet", why: `تبدأ في ${dm(m.start)}.`, act: "جهّز الحملات قبل الموعد." };
  if (m.dayNo > 3 && aggregate(m.c.daily, addDays(m.ref, -2), m.ref).spend < 0.5) return { k: "stop", title: "No spend", why: "لم يُصرف شيء يُذكر في آخر 3 أيام والفترة ما زالت مفتوحة.", act: "افتح Ads Manager: إعلان مرفوض، أو ميزانية منتهية، أو حملة متوقفة." };
  if (m.budget > 0 && m.left > 0 && m.allowed <= 0) return { k: "cut", title: "Budget used up", why: `صُرف ${usd(m.spent)} من ${usd(m.budget)}، والمتبقي على نهاية الفترة: ${daysAr(m.left)}.`, act: "أوقف الحملات الآن، أو اتفق مع العميل على ميزانية إضافية وحدّثها في Plan.", short: "انتهت الميزانية والفترة ما زالت مفتوحة.", nums: [["Spent", usd(m.spent)], ["Budget", usd(m.budget)], ["Days left", int(m.left)]] };
  const full = diffDays(m.start, m.ref) + 1;
  if (full < 3) return { k: "wait", fresh: true, title: "Period just started", why: `بدأت الفترة في ${dm(m.start)}، ولم تكتمل 3 أيام بعد.`, act: `لا تغيّر شيئًا. أول قرار يظهر يوم ${dm(addDays(m.start, 3))}.` };
  if (cur.results < 20 && cur.spend < (target || 1) * 20) return { k: "wait", title: "Wait: not enough data", why: `${int(cur.results)} نتيجة فقط في 7 أيام.`, act: "لا تحكم قبل 20 نتيجة على الأقل، أو صرف ما يعادلها." };
  const good = target === null || (cur.cost !== null && cur.cost <= target * 1.1), rising = up !== null && up > 0.25;
  if (!good || rising) {
    const bad = funnel.slice(0, 3).filter((f) => f.state === "bad" || f.state === "warn").sort((a, b) => Math.abs(b.change || 0) - Math.abs(a.change || 0))[0];
    return {
      k: bad?.key === "cpm" ? "audience" : bad?.key === "conv" ? "offer" : "creative",
      title: bad?.key === "cpm" ? "Widen the audience" : bad?.key === "conv" ? "Improve the offer and welcome message" : "Change the video",
      why: `تكلفة ${unit} ${usd(cur.cost)}${target ? ` والهدف ${usd(target)}` : ""}${up !== null ? `، ${up >= 0 ? "ارتفعت" : "انخفضت"} ${p(up)} عن الأسبوع السابق.` : "."}`,
      act: bad ? `الخلل في ${bad.ar}: ${bad.fix}` : "لم تتغير مرحلة واحدة بوضوح. أوقف الإعلان الأغلى وأدخل بديلًا واحدًا.",
      short: !good ? `تكلفة ${unit} أعلى من الهدف.` : `تكلفة ${unit} ارتفعت عن الأسبوع السابق.`, nums: up === null ? [costNum, nowNum] : [costNum, ["Week before", usd(prev.cost)], ["Change", ltr(`${up >= 0 ? "+" : "-"}${Math.round(Math.abs(up) * 100)}%`)]],
    };
  }
  if (m.prim === "messages" && m.plan?.goal !== "messages") {
    if (m.results7 === null) return { k: "need", title: m.sale === "order" ? "Enter the orders" : "Enter the bookings", why: `تكلفة الرسالة جيدة: ${usd(cur.cost)}${target ? ` والهدف ${usd(target)}` : ""}.`, act: "إلى أن تدخلها: لا تغيّر شيئًا في الحملات.", short: "تكلفة الرسالة جيدة، وينقص رقم واحد لنحكم على النتيجة.", nums: [costNum, ["Messages", int(m.msgs7)]] };
    if (m.msgs7 && m.results7 / m.msgs7 < m.resultRate * 0.8) return { k: "reply", title: "Review the replies with the client", why: `${int(m.msgs7)} رسالة، و${int(m.results7)} ${m.sale === "order" ? "طلب" : "حجز"}. النسبة ${p(m.results7 / m.msgs7)} والهدف ${p(m.resultRate)}.`, act: `لا تزد الميزانية. افحص آخر 20 محادثة: سرعة الرد، والسعر، ${m.sale === "order" ? "وهل طُلب من الزبون إتمام الطلب" : "وهل أُعطي الشخص موعدًا وعنوانًا واضحين"}.`, short: m.sale === "order" ? "الرسائل جيدة، لكن القليل منها يصبح طلبًا." : "الرسائل جيدة، لكن القليل منها يحضر ويحجز.",
      nums: [["Messages", int(m.msgs7)], [m.sale === "order" ? "Orders" : "Bookings", int(m.results7)], ["Rate", p(m.results7 / m.msgs7), `goal ${p(m.resultRate)}`]] };
  }
  if (m.pace === "over" && m.left > 2) {
    const early = Math.max(1, Math.round(m.left - (m.allowed * m.left) / m.rate)), extra = Math.ceil((m.projected - m.budget) / 10) * 10;
    return { k: "cut", title: `Cut spend to $${Math.floor(m.allowed)} a day`, why: `الأداء جيد، لكن الصرف ${usd(m.rate)} يوميًا${m.rateParts.length > 1 ? ` (${m.rateParts.map((p) => `${TYPE_AR[p.t]} ${usd(p.perDay)}`).join("، ")})` : ""}، فتنتهي الميزانية قبل الموعد بنحو ${early === 2 ? "يومين" : daysAr(early)}.`, act: `خفّض ميزانية المجموعة الإعلانية الأغلى تكلفة، أو اطلب من العميل ${usd(extra)} إضافية.`, short: `الأداء جيد، لكن الميزانية تنتهي قبل الموعد بنحو ${early === 2 ? "يومين" : daysAr(early)}.`, nums: [[nowNum[0], nowNum[1], m.rateParts.length > 1 ? m.rateParts.map((x) => `${TYPE_LABEL[x.t]} ${usd(x.perDay)}`).join(", ") : undefined], fitNum, ["Over the budget at the end", usd(extra)]] };
  }
  const strong = (target !== null && cur.cost !== null && cur.cost <= target * 0.9) || (up !== null && up < -0.1);
  if (strong && m.left > 2 && m.budget > 0) {
    if (m.rate * 1.2 <= m.allowed * 1.05) return { k: "scale", title: "Raise the budget 20%", why: `تكلفة ${unit} ${usd(cur.cost)}، أفضل من الهدف أو من الأسبوع السابق.`, act: "زد الميزانية 20%، ثم راجع التكلفة بعد 3 أيام.", short: `تكلفة ${unit} ممتازة، والميزانية تسمح بزيادة.`, nums: [costNum, nowNum, ["Raise it to", usd(m.rate * 1.2), `up to ${usd(m.allowed)}`]] };
    if (m.allowed < m.rate) return { k: "hold", title: "Keep the spend as it is", why: `الأداء جيد. تصرف ${usd(m.rate)} يوميًا، والمناسب للميزانية ${usd(Math.max(0, m.allowed))}. الفرق بسيط.`, act: "لا ترفع الميزانية ولا تخفّضها.", short: "الأداء جيد، والصرف قريب من المناسب للميزانية.", nums: [costNum, nowNum, fitNum] };
  }
  return { k: "hold", title: "Leave it as it is", why: `الأداء مستقر وتكلفة ${unit} ${usd(cur.cost)} ضمن الهدف.`, act: "اترك الحملات تعمل وراجعها في الموعد القادم.", short: "الأداء مستقر وضمن الهدف.", nums: [costNum, nowNum, ...(m.left > 0 && m.budget > 0 ? [fitNum] : [])] };
}

export type AdVerdict = { k: "win" | "ok" | "watch" | "stop" | "wait"; t: string };
/** One ad against the stricter of the target and the period's average */
export function adVerdict(a: { spend: number; result: number }, target: number | null, avg: number | null): AdVerdict {
  const t = target && avg ? Math.min(target, avg) : target || avg, cost = a.result > 0 ? a.spend / a.result : null;
  if (!t) return { k: "wait", t: "No target" };
  if (a.result >= 20 && cost !== null && cost <= t * 0.8) return { k: "win", t: "Winner: keep it on" };
  if (a.spend >= t * 3 && (cost === null || cost >= t * 2)) return { k: "stop", t: "Stop it" };
  if (a.spend < t * 5) return { k: "wait", t: "Not tested enough" };
  return cost !== null && cost > t * 1.2 ? { k: "watch", t: "Expensive" } : { k: "ok", t: "Keep" };
}

export type Past = { from: string; to: string; spend: number; results: number; cost: number | null };
export type Outcome = { state: "good" | "part" | "bad"; title: string; ar: string; checks: { t: string; ok: boolean | null; d: string }[]; results: number | null; costEach: number | null; weeksLogged: number };

export function outcomeOf(m: Model): Outcome {
  const a = m.primTotal, share = Math.min(1, Math.max(0, diffDays(m.start, m.ref) + 1) / m.len), checks: Outcome["checks"] = [];
  const logged = m.reviews.filter((w) => w.due >= m.start && w.due <= addDays(m.end, 7) && w.bookings !== null);
  const results = m.hasOrders ? sum(m.c.orders.filter((o) => o.day >= m.start && o.day <= m.ref), (o) => o.n) : logged.length ? sum(logged, (w) => Number(w.bookings)) : null;
  const msgs = m.hasOrders ? a.results : sum(logged, (w) => Number(w.msgs)), money = m.hasOrders ? a.spend : sum(logged, (w) => Number(w.spend));
  const en = (x: string) => x.replace(/[\u2066\u2069]/g, ""), aware = m.plan?.goal === "awareness";
  const goalN = m.plan && m.target && m.prim === "messages" ? m.plan.alloc.messages / m.target : null;
  if (aware && m.plan) for (const [t, l, k] of [["reach", "Reach", 1000], ["engagement", "Engagement", 1]] as const) {
    const x = m.byType[t], lim = Number(m.c.alert_limits?.[t]) || (t === m.prim ? m.target : null), cost = x ? cprValue(t, x.spend, x.results) : null;
    if (!lim) { checks.push({ t: `${l} target`, ok: null, d: "No cost target set" }); continue; }
    const want = (m.plan.alloc[t] / lim) * k * share;
    checks.push({ t: `${l} cost on target`, ok: cost === null ? null : cost <= lim * 1.1, d: cost === null ? "Not started" : en(`${usd(cost)} vs ${usd(lim)}`) });
    checks.push({ t: `${l} on plan`, ok: (x?.results || 0) >= want * 0.9, d: en(`${int(x?.results || 0)} of ${int(want)}${m.ended ? "" : " expected by now"}`) });
  }
  if (!aware && m.target && a.cost !== null) checks.push({ t: "Cost on target", ok: a.cost <= m.target * 1.1, d: en(`${usd(a.cost)} vs ${usd(m.target)}`) });
  if (goalN) checks.push({ t: "Messages on plan", ok: a.results >= goalN * share * 0.9, d: en(`${int(a.results)} of ${int(goalN * share)}${m.ended ? "" : " expected by now"}`) });
  if (m.prim === "messages" && m.plan?.goal !== "messages") checks.push({ t: m.sale === "order" ? "Order rate" : "Booking rate", ok: results === null || !msgs ? null : results / msgs >= m.resultRate * 0.9, d: results === null || !msgs ? "Not logged yet" : en(`${pctText(results / msgs)}, goal ${pctText(m.resultRate)}`) });
  const core = checks.slice();
  if (m.budget) checks.push({ t: "Spend within budget", ok: m.projected <= m.budget * 1.08 && m.projected >= m.budget * 0.85, d: en(`${m.ended ? "Spent" : "Heading to"} ${usd(m.projected)} of ${usd(m.budget)}`) });
  const state = core.some((x) => x.ok === false) ? "bad" : !core.length || core.some((x) => x.ok === null) ? "part" : "good";
  return { state, title: state === "bad" ? "Target missed" : state === "good" ? "Successful" : aware ? "Cost targets missing" : m.target ? "Ads are good, results not logged" : "No target to judge by",
    ar: state === "bad" ? "لم يحقق الهدف" : state === "good" ? "ناجح" : "غير مكتملة", checks, results, costEach: results && money ? money / results : null, weeksLogged: m.hasOrders ? 0 : logged.length };
}

/** internal = with the verdict, the plan comparison and the decision log; otherwise the text is ready to send to the client */
export function reportText(m: Model, past: Past[], internal: boolean, sales?: string): string {
  const o = outcomeOf(m), a = m.primTotal, L: string[] = [], isMsg = m.prim === "messages", p = past[0];
  L.push(`تقرير ${m.c.name}`, `الفترة: ${dm(m.start)} إلى ${dm(m.end)}${m.ended ? "" : " (حتى الآن)"}`, "", ...(internal ? [`النتيجة: ${o.ar}`, ""] : []), `الصرف: ${usd(m.spent)} من ${usd(m.budget)}`);
  L.push(`${isMsg ? "الرسائل" : TYPE_AR[m.prim]}: ${int(a.results)} بتكلفة ${usd(a.cost)}${isMsg ? " للرسالة" : m.prim === "reach" ? " لكل 1000" : ""}`);
  if (o.results !== null) L.push(`${m.sale === "order" ? "الطلبات" : "الحجوزات"}: ${int(o.results)}${o.costEach ? `، تكلفة الواحد ${usd(o.costEach)}` : ""}${o.weeksLogged ? ` (${o.weeksLogged === 1 ? "أسبوع واحد مسجل" : `${int(o.weeksLogged)} أسابيع مسجلة`})` : ""}`);
  if (internal && sales) L.push(sales);
  for (const [t, x] of Object.entries(m.byType) as [CampaignType, TypeTotal][]) if (t !== m.prim && x.spend >= 1) L.push(`${TYPE_AR[t]}: ${int(x.results)} مقابل ${usd(x.spend)}`);
  if (p && m.ended) {
    const c = ch(a.cost, p.cost), r = ch(a.results, p.results || null);
    if (c !== null && r !== null) L.push("", `مقارنة بالفترة السابقة: ${r >= 0 ? "زادت" : "قلّت"} النتائج ${pctText(Math.abs(r))}، و${c <= 0 ? "انخفضت" : "ارتفعت"} التكلفة ${pctText(Math.abs(c))}.`);
  } else if (p && a.cost !== null && p.cost) { const c = a.cost / p.cost - 1; L.push("", `التكلفة ${c <= 0 ? "أقل" : "أعلى"} من الفترة السابقة بنسبة ${pctText(Math.abs(c))}.`); }
  if (m.weeks.length) L.push("", "الأسابيع:", ...m.weeks.map((w) => `${w.i}) ${usd(w.all)}${m.prim === "reach" ? "" : `، ${int(w.results)} ${isMsg ? "رسالة" : TYPE_AR[m.prim]}`}${w.cost === null ? "" : `، ${usd(w.cost)}`}`));
  const dec = m.reviews.filter((w) => w.choice && w.due >= m.start && w.due <= addDays(m.end, 7)).reverse();
  if (internal && dec.length) L.push("", "القرارات:", ...dec.map((w) => `${dm(w.due)}: ${choiceAr(w.choice)}${w.reason ? `، ${w.reason}` : ""}`));
  return L.join("\n");
}

// ---------- today's tasks ----------
export type Step = "plan" | "track" | "decide" | "report";
export type Task = { clientId: string; client: string; kind: string; prio: 1 | 2 | 3; step: Step; title: string; detail: string; tone: "bad" | "warn" };

export function clientTasks(m: Model): Task[] {
  const T: Task[] = [], t = m.today, k = m.verdict.k;
  const add = (kind: string, prio: Task["prio"], step: Step, title: string, detail: string, tone: Task["tone"]) => T.push({ clientId: m.c.id, client: m.c.name, kind, prio, step, title, detail, tone });
  const open = !m.ended && !m.noPeriod;
  if (k === "stop" && open) add("stop", 1, "track", m.verdict.title, m.verdict.why, "bad");
  if (m.c.account_status === "grace_period" && open) add("grace", 1, "track", "Pay before the ads stop", "الحساب في مهلة السداد.", "bad");
  if (m.ended || m.noPeriod) {
    if (m.ended && !m.report) add("report", 2, "report", "Write the period report", `انتهت ${dm(m.end)}.`, "warn");
    const debt = ACCOUNT_STOP[String(m.c.account_status || "")];
    add("newplan", 3, "plan", "Start a new plan", `لا توجد فترة مفتوحة.${debt ? ` ${debt}.` : ""}`, "warn");
    return T;
  }
  if (!m.plan) add("plan", 3, "plan", "Enter the plan", "عدد الفيديوهات والبوستات والهدف.", "warn");
  if (k === "stop" || k === "future") return T;
  if (m.pace === "over") add("pace", 2, "track", "Spending too fast", `المتوقع ${usd(m.projected)} من ${usd(m.budget)}.`, "bad");
  if (!m.verdict.fresh && !m.early && !m.review?.choice && (m.due === t || (m.plan && m.due >= m.start))) add("review", m.due === t ? 2 : 3, "decide", `Weekly decision: ${m.verdict.title}`, m.due === t ? "موعده اليوم." : `كان موعده ${DAY_AR[m.reviewDay]}.`, m.light === "red" ? "bad" : "warn");
  const cp = m.plan && m.points.find((x) => x.day === t || x.day === addDays(t, -1));
  if (cp) add("point" + cp.n, 2, cp.n === m.len ? "report" : "track", `Day ${cp.n} check`, cp.text, "warn");
  if (m.pace === "under") add("pace", 3, "track", "Spending too slowly", `المتوقع ${usd(m.projected)} من ${usd(m.budget)}.`, "warn");
  return T.sort((a, b) => a.prio - b.prio);
}

/** Where a step lives: the plan on the client page, everything else on Performance */
export const stepHref = (id: string, step: Step) => (step === "plan" ? `/clients/${id}` : `/performance?client=${id}&step=${step}`);
/** The Performance step that matters now */
export const followStep = (m: Model): Exclude<Step, "plan"> => (m.ended ? "report" : m.noPeriod || m.review?.choice || m.verdict.fresh || m.verdict.k === "future" || m.verdict.k === "stop" || m.due !== m.today ? "track" : "decide");
/** The page to open first for a client */
export const nextStep = (m: Model): Step => (m.noPeriod || (m.ended && m.report) || (!m.ended && !m.plan) ? "plan" : followStep(m));
