import "server-only";
import { withMart } from "@/db/datamart";
import { fillDays, periodRange, type DayPoint, type SalesParams } from "@/lib/sales";
import type { ClientAccess } from "@/server/spk-dashboard";

/**
 * Query Dashboard Penjualan (BCTOne fnb/retail; mart_sales_*, mart_stock_level — ADR 0016 addendum 2026-12-20).
 * SQL konstanta + parameter posisi; kolom rupiah hanya DIPILIH bila `canSeeValue` (grup Odoo manajer POS/penjualan/
 * akuntan/admin). Isolasi client = RLS app.client.
 */

export type Ranked = { name: string; sub?: string; qty: number; revenue: number | null; orders?: number };
export type StockRow = { product: string; category: string; qty: number; min: number | null; status: string };

export type SalesDashboard = {
  refreshedAt: Date | null;
  outlets: string[];
  kpi: {
    revenue: number | null; prevRevenue: number | null; orders: number; prevOrders: number; refunds: number | null;
    todayRevenue: number | null; todayOrders: number;
  };
  days: DayPoint[];
  hours: { hour: number; orders: number; revenue: number | null }[];
  products: Ranked[];
  categories: Ranked[];
  outletsRank: Ranked[];
  payments: Ranked[];
  stock: { habis: number; menipis: number; aman: number; rows: StockRow[] } | null;
};

const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));

export async function getSalesDashboard(sub: string, access: ClientAccess, p: SalesParams, now = new Date()): Promise<SalesDashboard> {
  const v = access.canSeeValue;
  const r = periodRange(now, p.period);
  return withMart({ sub, client: access.client }, async (c, env) => {
    // $1 env, $2 from, $3 to, $4 outlet ('' = semua). Baris order = transaksi; refund = is_refund (nilai negatif).
    const F = `env = $1 AND day BETWEEN $2::date AND $3::date AND ($4::text = '' OR outlet = $4)`;
    const args = [env, r.from, r.to, p.outlet];
    const LF = `o.env = $1 AND o.day BETWEEN $2::date AND $3::date AND ($4::text = '' OR o.outlet = $4)`;
    const [meta, kpi, prev, today, days, hours, products, categories, outlets, payments, stock] = await Promise.all([
      c.query(`SELECT max(refreshed_at) AS at, coalesce(array_agg(DISTINCT outlet ORDER BY outlet), '{}') AS outlets
                 FROM mart.mart_sales_order WHERE env = $1`, [env]),
      c.query(`SELECT count(*) FILTER (WHERE NOT is_refund)::int AS orders, ${v ? "coalesce(sum(amount_total), 0)" : "NULL"} AS revenue,
                      ${v ? "coalesce(-sum(amount_total) FILTER (WHERE is_refund), 0)" : "NULL"} AS refunds
                 FROM mart.mart_sales_order WHERE ${F}`, args),
      c.query(`SELECT count(*) FILTER (WHERE NOT is_refund)::int AS orders, ${v ? "coalesce(sum(amount_total), 0)" : "NULL"} AS revenue
                 FROM mart.mart_sales_order WHERE ${F}`, [env, r.prevFrom, r.prevTo, p.outlet]),
      c.query(`SELECT count(*) FILTER (WHERE NOT is_refund)::int AS orders, ${v ? "coalesce(sum(amount_total), 0)" : "NULL"} AS revenue
                 FROM mart.mart_sales_order WHERE ${F}`, [env, r.to, r.to, p.outlet]),
      c.query(`SELECT to_char(day, 'YYYY-MM-DD') AS day, count(*) FILTER (WHERE NOT is_refund)::int AS orders,
                      ${v ? "sum(amount_total)" : "NULL"} AS revenue
                 FROM mart.mart_sales_order WHERE ${F} GROUP BY day`, args),
      c.query(`SELECT extract(hour FROM ts_local)::int AS hour, count(*) FILTER (WHERE NOT is_refund)::int AS orders,
                      ${v ? "sum(amount_total)" : "NULL"} AS revenue
                 FROM mart.mart_sales_order WHERE ${F} GROUP BY 1 ORDER BY 1`, args),
      c.query(`SELECT l.product AS name, l.category AS sub, sum(l.qty) AS qty, ${v ? "sum(l.revenue)" : "NULL"} AS revenue
                 FROM mart.mart_sales_line l JOIN mart.mart_sales_order o ON o.client_slug = l.client_slug AND o.env = l.env
                   AND o.channel = l.channel AND o.order_id = l.order_id
                WHERE ${LF} GROUP BY 1, 2 ORDER BY ${v ? "4" : "3"} DESC NULLS LAST, 1 LIMIT 10`, args),
      c.query(`SELECT l.category AS name, sum(l.qty) AS qty, ${v ? "sum(l.revenue)" : "NULL"} AS revenue
                 FROM mart.mart_sales_line l JOIN mart.mart_sales_order o ON o.client_slug = l.client_slug AND o.env = l.env
                   AND o.channel = l.channel AND o.order_id = l.order_id
                WHERE ${LF} GROUP BY 1 ORDER BY ${v ? "3" : "2"} DESC NULLS LAST, 1 LIMIT 8`, args),
      c.query(`SELECT outlet AS name, count(*) FILTER (WHERE NOT is_refund)::int AS orders, ${v ? "sum(amount_total)" : "NULL"} AS revenue
                 FROM mart.mart_sales_order WHERE ${F} GROUP BY 1 ORDER BY ${v ? "3" : "2"} DESC NULLS LAST, 1`, args),
      c.query(`SELECT p.method AS name, count(DISTINCT p.order_id)::int AS orders, ${v ? "sum(p.amount)" : "NULL"} AS revenue
                 FROM mart.mart_sales_payment p JOIN mart.mart_sales_order o ON o.client_slug = p.client_slug AND o.env = p.env
                   AND o.channel = 'pos' AND o.order_id = p.order_id
                WHERE ${LF} GROUP BY 1 ORDER BY ${v ? "3" : "2"} DESC NULLS LAST, 1`, args),
      c.query(`SELECT product, category, qty_on_hand, min_qty, status FROM mart.mart_stock_level WHERE env = $1
                ORDER BY array_position(ARRAY['habis','menipis','aman'], status), qty_on_hand, product`, [env]),
    ]);
    const k = kpi.rows[0] ?? {};
    const pv = prev.rows[0] ?? {};
    const td = today.rows[0] ?? {};
    const rank = (rows: Record<string, unknown>[]): Ranked[] =>
      rows.map((x) => ({
        name: String(x.name ?? "-"), ...(x.sub ? { sub: String(x.sub) } : {}), qty: num(x.qty),
        revenue: v ? num(x.revenue) : null, ...(x.orders !== undefined ? { orders: num(x.orders) } : {}),
      }));
    const stockRows: StockRow[] = stock.rows.map((x) => ({
      product: x.product, category: x.category, qty: num(x.qty_on_hand),
      min: x.min_qty === null ? null : num(x.min_qty), status: x.status,
    }));
    const count = (s: string) => stockRows.filter((x) => x.status === s).length;
    return {
      refreshedAt: meta.rows[0]?.at ?? null,
      outlets: meta.rows[0]?.outlets ?? [],
      kpi: {
        revenue: v ? num(k.revenue) : null, prevRevenue: v ? num(pv.revenue) : null,
        orders: num(k.orders), prevOrders: num(pv.orders), refunds: v ? num(k.refunds) : null,
        todayRevenue: v ? num(td.revenue) : null, todayOrders: num(td.orders),
      },
      days: fillDays(r.from, r.to, days.rows.map((x) => ({ day: x.day, orders: num(x.orders), revenue: v ? num(x.revenue) : null })), v),
      hours: hours.rows.map((x) => ({ hour: num(x.hour), orders: num(x.orders), revenue: v ? num(x.revenue) : null })),
      products: rank(products.rows),
      categories: rank(categories.rows),
      outletsRank: rank(outlets.rows),
      payments: rank(payments.rows),
      stock: stockRows.length ? { habis: count("habis"), menipis: count("menipis"), aman: count("aman"), rows: stockRows.filter((x) => x.status !== "aman").slice(0, 20) } : null,
    };
  });
}
