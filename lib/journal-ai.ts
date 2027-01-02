import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, todayStr } from "./dates";
import { askAI } from "./ai";
import { campaignStart, computeProgress } from "./progress";
import { resolveGoal } from "./auto-goal";
import { cprValue, TYPE_LABEL, asShown, viewType } from "./results";

const TZ = process.env.APP_TIMEZONE || "Asia/Baghdad";
const nowHM = () => new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
const r2 = (n: number) => Math.round(n * 100) / 100;

const SYSTEM = `You write the daily note of a media buyer's journal for ONE client. You get a JSON snapshot: yesterday's numbers per running campaign, the average of the days before, the month so far against the goal, and the buyer's own recent notes.
Write in simple Iraqi-friendly Arabic; keep numbers, campaign names and technical terms in English.
Write 3 to 6 short lines, plain text only (no markdown, no bullets symbols, no emojis, no headings):
1) what happened yesterday that matters (good or bad) with the key number and the comparison that proves it;
2) why, if the data shows it;
3) what to watch or do today. If the buyer's recent notes mention something he did, say how it worked.
Rules: use only numbers in the data, never invent. Never sum or compare different result types; reach cost is per 1,000. Campaigns with stopped:true are history: never judge them. If nothing important happened, write one line saying so. Do not repeat raw numbers without a judgment.`;

/** Builds the snapshot, asks the AI and saves the answer as today's AI note of this client. */
export async function writeJournalNote(db: SupabaseClient, clientId: string): Promise<{ ok: boolean; text: string }> {
  const today = todayStr(), yesterday = addDays(today, -1);
  const { data: c } = await db.from("clients").select("id,name,period_start,period_end,budget,alert_limits").eq("id", clientId).single();
  if (!c) return { ok: false, text: "Client not found" };
  if (!c.period_start) return { ok: false, text: "No period set" };

  const { data: camps } = await db.from("campaigns").select("id,name,type,optimization_goal,effective_status,start_time,stop_time").eq("client_id", c.id);
  const ids = (camps || []).map((k: any) => k.id);
  if (!ids.length) return { ok: false, text: "No campaigns" };
  const [{ data: daily }, { data: ranges }, { data: goals }, { data: notes }, { data: thr }] = await Promise.all([
    db.from("insights_daily").select("entity_id,day,spend,results,purchases").eq("level", "campaign").in("entity_id", ids).gte("day", addDays(today, -9)).lte("day", yesterday),
    db.from("insights_range").select("entity_id,spend,results,purchases,auto_budget,synced_at").eq("level", "campaign").eq("date_from", c.period_start).in("entity_id", ids).order("synced_at", { ascending: false }),
    db.from("campaign_goals").select("campaign_id,budget,target").eq("period_start", c.period_start).in("campaign_id", ids),
    db.from("journal_notes").select("campaign_id,day,body").eq("client_id", c.id).eq("source", "user").gte("day", addDays(today, -4)).order("day"),
    db.from("settings").select("value").eq("key", "late_threshold"),
  ]);
  const threshold = Number(((thr as any[]) || [])[0]?.value) || 95;
  const nowMs = Date.now();

  const out: any[] = [];
  for (const k of camps as any[]) {
    const mine = asShown(daily as any[], camps as any[]).filter((d: any) => d.entity_id === k.id);
    const y = mine.find((d: any) => d.day === yesterday);
    const ysp = y ? Number(y.spend) : 0;
    const r = asShown(ranges as any[], camps as any[]).find((x: any) => x.entity_id === k.id);
    const sp = r ? Number(r.spend) : 0, res = r ? Number(r.results) : 0;
    const on = String(k.effective_status || "") === "ACTIVE" && !(k.stop_time && Date.parse(k.stop_time) <= nowMs);
    if (!(ysp > 0) && !(on && sp > 0.5)) continue; // not part of yesterday's story
    const type = viewType(k);
    const before = mine.filter((d: any) => d.day !== yesterday && Number(d.spend) > 0);
    const bs = before.reduce((a: number, d: any) => a + Number(d.spend), 0), bq = before.reduce((a: number, d: any) => a + Number(d.results), 0);
    const g = resolveGoal((goals || []).find((x: any) => x.campaign_id === k.id), r?.auto_budget, type, (c.alert_limits as any)?.[type]);
    let status: string | null = null;
    if (on && g.target && g.target > 0 && sp > 0.5) {
      status = computeProgress({
        type, periodStart: campaignStart(c.period_start, k.start_time, c.period_end), periodEnd: c.period_end, today,
        result: res, spend: sp, goalTarget: g.target, goalBudget: g.budget, threshold,
      }).status;
    }
    const price = (s: number, q: number) => { const v = cprValue(type, s, q); return v === null ? null : r2(v); };
    out.push({
      campaign: k.name, type: TYPE_LABEL[type], stopped: on ? undefined : true,
      yesterday: y ? { spend: r2(ysp), results: Number(y.results), costPerResult: price(ysp, Number(y.results)) } : { spend: 0 },
      previousDaysAvg: before.length ? { spendPerDay: r2(bs / before.length), resultsPerDay: Math.round(bq / before.length), costPerResult: price(bs, bq) } : null,
      costLimit: (c.alert_limits as any)?.[type] ?? null,
      month: { spend: r2(sp), results: res, target: g.target, budget: g.budget, status },
    });
  }
  if (!out.length) return { ok: false, text: "Nothing ran" };

  const spentAll = (ranges || []).reduce((a: number, x: any, i: number, arr: any[]) => (arr.findIndex((y) => y.entity_id === x.entity_id) === i ? a + Number(x.spend) : a), 0);
  const snapshot = {
    client: c.name, today, period: `${c.period_start} → ${c.period_end}`,
    clientBudget: Number(c.budget) || null, spentThisPeriod: r2(spentAll),
    campaigns: out,
    buyerNotes: (notes || []).map((n: any) => ({ day: n.day, campaign: (camps as any[]).find((k) => k.id === n.campaign_id)?.name || "general", note: String(n.body).slice(0, 400) })),
  };
  const ai = await askAI(SYSTEM, JSON.stringify(snapshot));
  if (!ai.ok) return { ok: false, text: ai.text };

  await db.from("journal_notes").delete().eq("client_id", c.id).eq("day", today).eq("source", "ai");
  const { error } = await db.from("journal_notes").insert({ client_id: c.id, campaign_id: null, day: today, body: ai.text.slice(0, 5000), source: "ai" });
  return error ? { ok: false, text: error.message } : { ok: true, text: ai.text };
}

/** Writes every client's note once a day at journal_time (default 08:00, app time zone). Called by the cron every minute. */
export async function runDueJournal(db: SupabaseClient): Promise<void> {
  const { data } = await db.from("settings").select("key,value").in("key", ["journal_time", "journal_last"]);
  const get = (k: string) => (data || []).find((r: any) => r.key === k)?.value;
  const at = String(get("journal_time") || "08:00").padStart(5, "0");
  const today = todayStr();
  if (nowHM() < at || get("journal_last") === today) return;
  await db.from("settings").upsert({ key: "journal_last", value: today }, { onConflict: "key" }); // mark first: never twice
  const { data: clients } = await db.from("clients").select("id").not("period_start", "is", null);
  for (const c of (clients || []) as any[]) await writeJournalNote(db, c.id).catch(() => null);
}
