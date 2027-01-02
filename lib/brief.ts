import type { SupabaseClient } from "@supabase/supabase-js";
import { todayStr } from "./dates";
import { notifyEnabled, sendTelegram } from "./telegram";
import { loadModels } from "./plan-data";
import { clientTasks } from "./plan";

const TZ = process.env.APP_TIMEZONE || "Asia/Baghdad";
const nowHM = () => new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());

/** Once a day at brief_time (default 09:00): today's tasks on Telegram, one line per client. Called by the cron every minute. */
export async function runDueBrief(db: SupabaseClient): Promise<void> {
  const { data } = await db.from("settings").select("key,value").in("key", ["brief_time", "brief_last"]);
  const get = (k: string) => ((data as any[]) || []).find((r) => r.key === k)?.value;
  const at = String(get("brief_time") || "09:00").padStart(5, "0"), today = todayStr();
  if (nowHM() < at || get("brief_last") === today) return;
  await db.from("settings").upsert({ key: "brief_last", value: today }, { onConflict: "key" }); // mark first: never twice
  if (!(await notifyEnabled(db, "notify_brief"))) return;
  const { models } = await loadModels(db);
  const top = models.map((m) => clientTasks(m)[0]).filter((t) => t && t.prio < 3).sort((a, b) => a.prio - b.prio);
  if (!top.length) return;
  await sendTelegram(`📋 Today\n\n${top.slice(0, 20).map((t) => `${t.tone === "bad" ? "🔴" : "🟡"} ${t.client}\n${t.title}\n${t.detail}`).join("\n\n")}`);
}
