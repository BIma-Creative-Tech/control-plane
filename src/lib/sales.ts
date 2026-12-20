import { z } from "zod";

/**
 * Dashboard Penjualan (BCTOne fnb/retail, owner 2026-12-20; mart_sales_* ADR 0016 addendum). Parameter halaman dan
 * olahan murni (deret harian lengkap, perubahan %, skala bar). Diuji unit.
 */
export const SALES_PERIODS = [7, 30, 90] as const;
export type SalesPeriod = (typeof SALES_PERIODS)[number];

const schema = z.object({
  client: z.string().regex(/^[a-z0-9-]{3,30}$/).optional().catch(undefined),
  period: z.coerce.number().pipe(z.union([z.literal(7), z.literal(30), z.literal(90)])).default(30).catch(30),
  outlet: z.string().trim().max(80).regex(/^[^\u0000-\u001f]*$/).default("").catch(""),
});
export type SalesParams = z.infer<typeof schema>;

export function parseSalesParams(sp: Record<string, string | string[] | undefined>): SalesParams {
  const one = (k: string) => (Array.isArray(sp[k]) ? sp[k]?.[0] : sp[k]);
  return schema.parse({ client: one("client"), period: one("period"), outlet: one("outlet") });
}

export function salesQuery(p: SalesParams, over: Partial<SalesParams> = {}): string {
  const m = { ...p, ...over };
  const sp = new URLSearchParams();
  if (m.client) sp.set("client", m.client);
  if (m.period !== 30) sp.set("period", String(m.period));
  if (m.outlet) sp.set("outlet", m.outlet);
  const s = sp.toString();
  return s ? `?${s}` : "";
}

/** Tanggal lokal WIB (YYYY-MM-DD) untuk `now` dikurangi `back` hari. */
export function wibDate(now: Date, back = 0): string {
  const t = new Date(now.getTime() + 7 * 3600_000 - back * 86_400_000);
  return t.toISOString().slice(0, 10);
}

/** Rentang periode: [from, to] inklusif (to = hari ini WIB) dan periode pembanding sebelumnya. */
export function periodRange(now: Date, days: number) {
  return { from: wibDate(now, days - 1), to: wibDate(now), prevFrom: wibDate(now, 2 * days - 1), prevTo: wibDate(now, days) };
}

export type DayPoint = { day: string; revenue: number | null; orders: number };

/** Deret harian lengkap from..to (hari tanpa transaksi = 0). */
export function fillDays(from: string, to: string, rows: readonly DayPoint[], withValue: boolean): DayPoint[] {
  const by = new Map(rows.map((r) => [r.day, r]));
  const out: DayPoint[] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86_400_000) {
    const day = new Date(t).toISOString().slice(0, 10);
    const r = by.get(day);
    out.push({ day, revenue: withValue ? (r?.revenue ?? 0) : null, orders: r?.orders ?? 0 });
  }
  return out;
}

/** Perubahan relatif terhadap periode sebelumnya; null bila pembanding 0 (tidak bermakna). */
export function pctChange(cur: number, prev: number): number | null {
  if (!prev) return null;
  return Math.round(((cur - prev) / Math.abs(prev)) * 1000) / 10;
}

export function changeText(p: number | null): string {
  if (p === null) return "belum ada pembanding";
  return `${p > 0 ? "+" : ""}${p.toLocaleString("id-ID")}% vs periode sebelumnya`;
}

/** Skala sumbu: batas atas "bulat" ≥ max (1/2/2,5/5 × 10^n). */
export function niceMax(max: number): number {
  if (max <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(max));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= max) return m * p;
  return 10 * p;
}
