import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, diffDays, maxDate } from "./dates";
import { fetchAll } from "./fetchall";
import type { Model, Past } from "./plan";

/** One period of the comparison: what was spent, and what was sold for it (in dollars) */
export type SalesRow = Past & {
  now: boolean; open: boolean;
  sold: number | null; typed: number | null; extra: number | null; auto: number | null; note: string;
  price: number | null; ownPrice: number | null; revenue: number | null; roas: number | null;
};

/** The open period first, then the earlier ones. Sales come from the CRM or the weekly entries; a typed total replaces them. */
export async function loadSales(sb: SupabaseClient, m: Model, past: Past[]): Promise<{ rows: SalesRow[]; ready: boolean }> {
  const all: Past[] = [{ from: m.start, to: m.ended ? m.end : m.today, spend: m.spent, results: m.primTotal.results, cost: m.primTotal.cost }, ...past];
  const store = m.sale === "order";
  const [{ data, error }, orders] = await Promise.all([
    sb.from("client_sales").select("period_start,sold,extra,price").eq("client_id", m.c.id).order("period_start"),
    store ? fetchAll<any>((a, b) => sb.from("crm_orders_daily").select("day,n").eq("client_id", m.c.id).order("day").range(a, b) as any) : Promise.resolve([] as any[]),
  ]);
  const saved = ((data as any[]) || []).map((r) => ({ from: r.period_start as string, sold: r.sold as number | null, extra: r.extra as number | null, price: r.price === null ? null : Number(r.price) }));
  const priced = saved.filter((r) => r.price !== null), crmStart: string = orders[0]?.day || "9999";
  // a period without its own average uses the nearest earlier one, otherwise the first one typed after it
  const priceOf = (from: string) => [...priced].reverse().find((r) => r.from <= from)?.price ?? priced[0]?.price ?? null;
  const rows = all.map((p, i): SalesRow => {
    const now = i === 0, open = now && !m.ended, s = saved.find((r) => r.from === p.from), next = now ? "9999" : all[i - 1].from;
    let auto: number | null = null, note = "";
    if (store && crmStart <= addDays(p.from, 2)) {
      const c = orders.filter((o) => o.day >= p.from && o.day <= p.to && o.day < next).reduce((q, o) => q + Number(o.n), 0);
      if (c > 0 || now) { auto = c; note = "from CRM"; }
    } else {
      const weeks = m.reviews.filter((w) => w.bookings !== null && w.to_day >= p.from && w.to_day <= p.to && w.to_day < next);
      if (weeks.length) {
        auto = weeks.reduce((q, w) => q + Number(w.bookings), 0);
        const days = new Set<string>(); for (const w of weeks) for (let d = maxDate(w.from_day, p.from); d <= w.to_day; d = addDays(d, 1)) days.add(d);
        const full = diffDays(p.from, open ? m.ref : p.to) + 1;
        if (s?.extra == null && days.size < full) note = `${days.size} of ${full} days`;
      }
    }
    const typed = open ? null : s?.sold ?? null, extra = !store ? s?.extra ?? null : null;
    const sold = typed ?? (auto === null && extra === null ? null : (auto || 0) + (extra || 0)), price = priceOf(p.from);
    const revenue = sold !== null && price ? sold * price : null;
    return { ...p, now, open, sold, typed, extra, auto, note: typed !== null ? "" : note, price, ownPrice: s?.price ?? null, revenue, roas: revenue !== null && p.spend > 0 ? revenue / p.spend : null };
  });
  return { rows, ready: !error };
}
