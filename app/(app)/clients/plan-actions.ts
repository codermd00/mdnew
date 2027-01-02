"use server";
import { revalidatePath } from "next/cache";
import { createServerSupabase } from "@/lib/supabase/server";
import { syncClient } from "@/lib/sync";
import { addDays, diffDays, todayStr } from "@/lib/dates";
import { CHOICES, outcomeOf, splitBudget, type GoalKind } from "@/lib/plan";
import { loadClientModel } from "@/lib/plan-data";

type R = { ok: boolean; message: string };
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const noTable = (m: string) => (/client_plans|client_reviews|client_reports|task_hidden|schema cache/i.test(m) ? "Run sql/030_plans.sql in Supabase first" : m);
async function user() {
  const sb = createServerSupabase();
  const { data } = await sb.auth.getUser();
  return data.user ? sb : null;
}
const refresh = (id: string) => { for (const p of ["/overview", "/clients", `/clients/${id}`, "/tasks", "/performance", "/content"]) revalidatePath(p); };

export type PlanForm = {
  client_id: string; period_start: string; period_end: string; budget: string; videos: string; posts: string; test_budget: string;
  reach: boolean; visit_budget: string; sales_budget: string; target_cost: string; target_engagement: string; target_reach: string; result_rate: string; review_day: number; goal: GoalKind;
};

/** Saves the plan, and the period and budget on the client itself (they stay the single source for every page). */
export async function savePlan(f: PlanForm): Promise<R> {
  const sb = await user();
  if (!sb) return { ok: false, message: "Unauthorized" };
  const num = (v: string) => (v.trim() === "" ? NaN : Number(v));
  const budget = num(f.budget), videos = num(f.videos), posts = num(f.posts);
  if (!(budget > 0)) return { ok: false, message: "Enter the budget" };
  if (!Number.isInteger(videos) || videos < 0 || videos > 200 || !Number.isInteger(posts) || posts < 0 || posts > 200) return { ok: false, message: "Enter the number of videos and posts" };
  if (!DAY.test(f.period_start) || !DAY.test(f.period_end) || f.period_end <= f.period_start) return { ok: false, message: "Period end must be after its start" };
  if (diffDays(f.period_start, f.period_end) > 120) return { ok: false, message: "The period is longer than 120 days" };
  const test = num(f.test_budget) > 0 ? num(f.test_budget) : 15, visit = num(f.visit_budget) > 0 ? num(f.visit_budget) : 0, sales = num(f.sales_budget) > 0 ? Math.min(num(f.sales_budget), budget) : 0;
  const pos = (v: string) => (num(v) > 0 ? num(v) : null), aware = f.goal === "awareness";
  const target = aware ? pos(f.target_engagement) : pos(f.target_cost), rate = num(f.result_rate) > 0 ? Math.min(100, num(f.result_rate)) : null;

  const { data: c } = await sb.from("clients").select("period_start,period_end,alert_limits").eq("id", f.client_id).maybeSingle();
  if (!c) return { ok: false, message: "Client not found" };
  const row = {
    client_id: f.client_id, period_start: f.period_start, period_end: f.period_end, budget, videos, posts, test_budget: test, reach: !!f.reach, visit_budget: visit, sales_budget: sales,
    target_cost: target, result_rate: rate, review_day: Math.min(6, Math.max(0, Number(f.review_day) || 0)), goal: ["bookings", "orders", "messages", "awareness"].includes(f.goal) ? f.goal : "bookings",
    alloc: splitBudget({ budget, videos, test_budget: test, reach: !!f.reach, visit_budget: visit, sales_budget: sales, goal: f.goal }), updated_at: new Date().toISOString(),
  };
  const { error } = await sb.from("client_plans").upsert(row, { onConflict: "client_id,period_start" });
  if (error) return { ok: false, message: /goal_check/.test(error.message) ? "Run sql/031_awareness.sql in Supabase first" : noTable(error.message) };
  const limits = { ...((c.alert_limits as Record<string, number>) || {}) };
  const put = (k: string, v: number | null) => { if (v) limits[k] = v; else delete limits[k]; };
  if (aware) { put("engagement", target); put("reach", pos(f.target_reach)); } else put("messages", target);
  const { error: ce } = await sb.from("clients").update({ period_start: f.period_start, period_end: f.period_end, budget, alert_limits: limits }).eq("id", f.client_id);
  if (ce) return { ok: false, message: ce.message };
  const moved = c.period_start !== f.period_start || c.period_end !== f.period_end;
  const s = moved && f.period_start <= todayStr() ? await syncClient(f.client_id) : null; // new dates: fetch their numbers now
  refresh(f.client_id);
  return { ok: true, message: s && !s.ok ? `Plan saved, but sync failed: ${s.detail}` : "Plan saved" };
}

/** Saves this week's review. The advertising numbers are read again on the server, never taken from the browser. */
export async function saveReview(i: { clientId: string; bookings: string; choice: string; reason: string }): Promise<R> {
  const sb = await user();
  if (!sb) return { ok: false, message: "Unauthorized" };
  const whole = (v: string) => (v.trim() === "" ? null : Number(v));
  const b = whole(i.bookings);
  if (b !== null && !(Number.isInteger(b) && b >= 0)) return { ok: false, message: "Use whole numbers" };
  if (i.choice && !CHOICES.some((c) => c.k === i.choice)) return { ok: false, message: "Choose a decision" };
  const x = await loadClientModel(sb, i.clientId);
  if (!x) return { ok: false, message: "Client not found" };
  const { m } = x;
  // a number already logged belongs to the 7 days it was asked for: saving again keeps them
  const r = m.review, days = r && r.bookings !== null && b !== null ? { from_day: r.from_day, to_day: r.to_day, msgs: r.msgs, spend: r.spend, cost: r.cost } : { from_day: m.rateFrom, to_day: m.ref, msgs: m.cur.results, spend: m.cur.spend, cost: m.cur.cost };
  const { error } = await sb.from("client_reviews").upsert({
    client_id: i.clientId, due: m.due, ...days,
    bookings: b, choice: i.choice || null, reason: i.reason.trim().slice(0, 500) || null, verdict: m.verdict.k, updated_at: new Date().toISOString(),
  }, { onConflict: "client_id,due" });
  if (error) return { ok: false, message: noTable(error.message) };
  refresh(i.clientId);
  return { ok: true, message: i.choice ? "Decision saved" : "Saved" };
}

export async function saveReport(i: { clientId: string; note: string; body: string }): Promise<R> {
  const sb = await user();
  if (!sb) return { ok: false, message: "Unauthorized" };
  const x = await loadClientModel(sb, i.clientId);
  if (!x || x.m.noPeriod) return { ok: false, message: "No period set" };
  const { error } = await sb.from("client_reports").upsert({
    client_id: i.clientId, period_start: x.m.start, period_end: x.m.end, outcome: outcomeOf(x.m).state, note: i.note.trim().slice(0, 2000) || null, body: i.body.slice(0, 12000), updated_at: new Date().toISOString(),
  }, { onConflict: "client_id,period_start" });
  if (error) return { ok: false, message: noTable(error.message) };
  refresh(i.clientId);
  return { ok: true, message: "Report saved" };
}

/** Hides one task of the Overview until tomorrow */
export async function hideTask(clientId: string, kind: string): Promise<R> {
  const sb = await user();
  if (!sb) return { ok: false, message: "Unauthorized" };
  const { error } = await sb.from("task_hidden").upsert({ client_id: clientId, kind: kind.slice(0, 40), day: todayStr() }, { onConflict: "client_id,kind" });
  revalidatePath("/overview");
  return error ? { ok: false, message: noTable(error.message) } : { ok: true, message: "" };
}

/** Sales of each period: a typed total for the earlier ones, the days before the weekly entries for the open one */
export async function saveSales(i: { clientId: string; rows: { from: string; open: boolean; count: string; price: string }[] }): Promise<R> {
  const sb = await user();
  if (!sb) return { ok: false, message: "Unauthorized" };
  const out: any[] = [];
  for (const r of i.rows.slice(0, 12)) {
    const count = r.count.trim() === "" ? null : Number(r.count), price = r.price.trim() === "" ? null : Number(r.price);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.from)) return { ok: false, message: "Wrong period" };
    if (count !== null && !(Number.isInteger(count) && count >= 0)) return { ok: false, message: "Use whole numbers for the count" };
    if (price !== null && !(price >= 0)) return { ok: false, message: "Use a number for the average" };
    out.push({ client_id: i.clientId, period_start: r.from, ...(r.open ? { extra: count } : { sold: count }), price: price || null, updated_at: new Date().toISOString() });
  }
  // the open period and the closed ones carry different columns, so they are saved apart
  for (const part of [out.filter((r) => !("sold" in r)), out.filter((r) => "sold" in r)]) {
    if (!part.length) continue;
    const { error } = await sb.from("client_sales").upsert(part, { onConflict: "client_id,period_start" });
    if (error) return { ok: false, message: /client_sales|schema cache/i.test(error.message) ? "Run sql/034_sales.sql in Supabase first" : error.message };
  }
  refresh(i.clientId);
  return { ok: true, message: "Sales saved" };
}
