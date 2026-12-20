import "server-only";
import type { PoolClient } from "pg";
import { withMart } from "@/db/datamart";
import { fillDays, periodRange, wibDate, type DayPoint, type SalesParams } from "@/lib/sales";
import type { Ranked, StockRow } from "@/server/sales-dashboard";
import type { ClientAccess } from "@/server/spk-dashboard";

/**
 * Query dashboard jasa & bengkel (owner 2026-12-20; mart_biz_invoice, mart_jasa_*, mart_repair* — ADR 0016 addendum 2).
 * SQL konstanta + parameter posisi; kolom rupiah hanya DIPILIH bila `canSeeValue`. Isolasi client = RLS app.client.
 * Patokan "hari ini" = tanggal WIB aplikasi (bukan waktu refresh mart).
 */

const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));

export type Aging = { bucket: string; count: number; amount: number | null }[];
export type Receivables = { open: number | null; overdue: number | null; overdueCount: number; billed: number | null; collectedCount: number; aging: Aging };

const AGING_BUCKETS = ["Belum jatuh tempo", "1–30 hari", "31–60 hari", "> 60 hari"] as const;

/** Piutang pelanggan (sisa invoice > 0) per umur jatuh tempo + total ditagih pada periode. */
async function receivables(c: PoolClient, env: string, v: boolean, from: string, to: string, today: string): Promise<Receivables> {
  const [ag, billed] = await Promise.all([
    c.query(
      `SELECT CASE WHEN invoice_date_due IS NULL OR invoice_date_due >= $2::date THEN 0
                   WHEN $2::date - invoice_date_due <= 30 THEN 1 WHEN $2::date - invoice_date_due <= 60 THEN 2 ELSE 3 END AS b,
              count(*)::int AS n, ${v ? "sum(amount_residual)" : "NULL"} AS amount
         FROM mart.mart_biz_invoice WHERE env = $1 AND amount_residual > 0 GROUP BY 1 ORDER BY 1`,
      [env, today],
    ),
    c.query(
      `SELECT ${v ? "coalesce(sum(amount_total), 0)" : "NULL"} AS billed,
              count(*) FILTER (WHERE payment_state IN ('paid', 'in_payment'))::int AS paid
         FROM mart.mart_biz_invoice WHERE env = $1 AND invoice_date BETWEEN $2::date AND $3::date`,
      [env, from, to],
    ),
  ]);
  const by = new Map(ag.rows.map((r) => [num(r.b), r]));
  const aging: Aging = AGING_BUCKETS.map((bucket, i) => ({ bucket, count: num(by.get(i)?.n), amount: v ? num(by.get(i)?.amount) : null }));
  const overdueRows = aging.slice(1);
  return {
    open: v ? aging.reduce((s, a) => s + (a.amount ?? 0), 0) : null,
    overdue: v ? overdueRows.reduce((s, a) => s + (a.amount ?? 0), 0) : null,
    overdueCount: overdueRows.reduce((s, a) => s + a.count, 0),
    billed: v ? num(billed.rows[0]?.billed) : null,
    collectedCount: num(billed.rows[0]?.paid),
    aging,
  };
}

const rank = (rows: Record<string, unknown>[], v: boolean): Ranked[] =>
  rows.map((x) => ({
    name: String(x.name ?? "-"), ...(x.sub ? { sub: String(x.sub) } : {}), qty: num(x.qty),
    revenue: v ? num(x.revenue) : null, ...(x.orders !== undefined ? { orders: num(x.orders) } : {}),
  }));

// ---------------------------------------------------------------- jasa

export type ProjectRow = { project: string; open: number; overdue: number; done: number; allocated: number; effective: number };
export type JasaDashboard = {
  refreshedAt: Date | null;
  kpi: {
    orders: number; orderValue: number | null; pipelineCount: number; pipelineValue: number | null; won: number; lost: number;
    tasksOpen: number; tasksOverdue: number; ticketsOpen: number; ticketsSlaFailed: number; hours: number; billableHours: number;
  };
  hoursDays: { day: string; hours: number; billable: number }[];
  orderDays: DayPoint[];
  pipeline: Ranked[];
  projects: ProjectRow[];
  people: Ranked[];
  tickets: { created: number; closed: number; avgHoursClose: number | null; byStage: Ranked[] };
  receivables: Receivables;
};

export async function getJasaDashboard(sub: string, access: ClientAccess, p: SalesParams, now = new Date()): Promise<JasaDashboard> {
  const v = access.canSeeValue;
  const r = periodRange(now, p.period);
  const today = wibDate(now);
  return withMart({ sub, client: access.client }, async (c, env) => {
    const P = [env, r.from, r.to];
    const [meta, orders, orderDays, leads, pipeline, tasks, projects, hours, people, tickets, ticketStages, rec] = await Promise.all([
      c.query(`SELECT max(refreshed_at) AS at FROM mart.mart_jasa_task WHERE env = $1`, [env]),
      c.query(`SELECT count(*)::int AS n, ${v ? "coalesce(sum(amount_total), 0)" : "NULL"} AS value FROM mart.mart_sales_order
                WHERE env = $1 AND channel = 'so' AND day BETWEEN $2::date AND $3::date`, P),
      c.query(`SELECT to_char(day, 'YYYY-MM-DD') AS day, count(*)::int AS orders, ${v ? "sum(amount_total)" : "NULL"} AS revenue
                 FROM mart.mart_sales_order WHERE env = $1 AND channel = 'so' AND day BETWEEN $2::date AND $3::date GROUP BY day`, P),
      c.query(`SELECT count(*) FILTER (WHERE status = 'open')::int AS open, ${v ? "coalesce(sum(expected_revenue) FILTER (WHERE status = 'open'), 0)" : "NULL"} AS value,
                      count(*) FILTER (WHERE status = 'won' AND closed_day BETWEEN $2::date AND $3::date)::int AS won,
                      count(*) FILTER (WHERE status = 'lost' AND coalesce(closed_day, created_day) BETWEEN $2::date AND $3::date)::int AS lost
                 FROM mart.mart_jasa_lead WHERE env = $1`, P),
      c.query(`SELECT stage AS name, count(*)::int AS orders, ${v ? "sum(expected_revenue)" : "NULL"} AS revenue
                 FROM mart.mart_jasa_lead WHERE env = $1 AND status = 'open' GROUP BY 1 ORDER BY 2 DESC, 1`, [env]),
      c.query(`SELECT count(*) FILTER (WHERE NOT is_closed)::int AS open,
                      count(*) FILTER (WHERE NOT is_closed AND deadline_day < $2::date)::int AS overdue
                 FROM mart.mart_jasa_task WHERE env = $1`, [env, today]),
      c.query(`SELECT project, count(*) FILTER (WHERE NOT is_closed)::int AS open,
                      count(*) FILTER (WHERE NOT is_closed AND deadline_day < $4::date)::int AS overdue,
                      count(*) FILTER (WHERE is_closed AND done_day BETWEEN $2::date AND $3::date)::int AS done,
                      sum(allocated_hours) FILTER (WHERE NOT is_closed) AS allocated, sum(effective_hours) FILTER (WHERE NOT is_closed) AS effective
                 FROM mart.mart_jasa_task WHERE env = $1 GROUP BY 1
                HAVING count(*) FILTER (WHERE NOT is_closed) > 0 OR count(*) FILTER (WHERE is_closed AND done_day BETWEEN $2::date AND $3::date) > 0
                ORDER BY 3 DESC, 2 DESC, 1 LIMIT 12`, [...P, today]),
      c.query(`SELECT to_char(day, 'YYYY-MM-DD') AS day, sum(hours) AS hours, sum(hours) FILTER (WHERE billable) AS billable
                 FROM mart.mart_jasa_timesheet WHERE env = $1 AND day BETWEEN $2::date AND $3::date GROUP BY day`, P),
      c.query(`SELECT employee AS name, sum(hours) AS qty, round(100.0 * sum(hours) FILTER (WHERE billable) / nullif(sum(hours), 0))::int AS orders
                 FROM mart.mart_jasa_timesheet WHERE env = $1 AND day BETWEEN $2::date AND $3::date GROUP BY 1 ORDER BY 2 DESC LIMIT 10`, P),
      c.query(`SELECT count(*) FILTER (WHERE NOT is_closed)::int AS open, count(*) FILTER (WHERE NOT is_closed AND sla_failed)::int AS sla,
                      count(*) FILTER (WHERE created_day BETWEEN $2::date AND $3::date)::int AS created,
                      count(*) FILTER (WHERE is_closed AND closed_day BETWEEN $2::date AND $3::date)::int AS closed,
                      avg(hours_close) FILTER (WHERE is_closed AND closed_day BETWEEN $2::date AND $3::date) AS avg_close
                 FROM mart.mart_jasa_ticket WHERE env = $1`, P),
      c.query(`SELECT stage AS name, count(*)::int AS orders FROM mart.mart_jasa_ticket WHERE env = $1 AND NOT is_closed GROUP BY 1 ORDER BY 2 DESC`, [env]),
      receivables(c, env, v, r.from, r.to, today),
    ]);
    const hourRows = new Map(hours.rows.map((x) => [x.day, x]));
    const hoursDays = fillDays(r.from, r.to, [], false).map((d) => ({
      day: d.day, hours: num(hourRows.get(d.day)?.hours), billable: num(hourRows.get(d.day)?.billable),
    }));
    const L = leads.rows[0] ?? {};
    const T = tasks.rows[0] ?? {};
    const K = tickets.rows[0] ?? {};
    return {
      refreshedAt: meta.rows[0]?.at ?? null,
      kpi: {
        orders: num(orders.rows[0]?.n), orderValue: v ? num(orders.rows[0]?.value) : null,
        pipelineCount: num(L.open), pipelineValue: v ? num(L.value) : null, won: num(L.won), lost: num(L.lost),
        tasksOpen: num(T.open), tasksOverdue: num(T.overdue), ticketsOpen: num(K.open), ticketsSlaFailed: num(K.sla),
        hours: hoursDays.reduce((s, d) => s + d.hours, 0), billableHours: hoursDays.reduce((s, d) => s + d.billable, 0),
      },
      hoursDays,
      orderDays: fillDays(r.from, r.to, orderDays.rows.map((x) => ({ day: x.day, orders: num(x.orders), revenue: v ? num(x.revenue) : null })), v),
      pipeline: rank(pipeline.rows, v),
      projects: projects.rows.map((x) => ({
        project: x.project, open: num(x.open), overdue: num(x.overdue), done: num(x.done), allocated: num(x.allocated), effective: num(x.effective),
      })),
      people: people.rows.map((x) => ({ name: x.name, sub: `${num(x.orders)}% bisa ditagih`, qty: Math.round(num(x.qty) * 10) / 10, revenue: null })),
      tickets: {
        created: num(K.created), closed: num(K.closed), avgHoursClose: K.avg_close === null || K.avg_close === undefined ? null : Math.round(num(K.avg_close) * 10) / 10,
        byStage: rank(ticketStages.rows, false),
      },
      receivables: rec,
    };
  });
}

// ---------------------------------------------------------------- bengkel

export type BengkelDashboard = {
  refreshedAt: Date | null;
  kpi: {
    incoming: number; prevIncoming: number; done: number; inProgress: number; draft: number; late: number;
    medianHours: number | null; revenue: number | null; warranty: number;
  };
  days: DayPoint[];
  states: Ranked[];
  units: Ranked[];
  parts: Ranked[];
  products: Ranked[];
  payments: Ranked[];
  stock: { habis: number; menipis: number; aman: number; rows: StockRow[] } | null;
  receivables: Receivables;
};

export const REPAIR_STATE_LABEL: Record<string, string> = {
  draft: "Baru (belum dikonfirmasi)", confirmed: "Dikerjakan", under_repair: "Dikerjakan", done: "Selesai", cancel: "Batal",
};

export async function getBengkelDashboard(sub: string, access: ClientAccess, p: SalesParams, now = new Date()): Promise<BengkelDashboard> {
  const v = access.canSeeValue;
  const r = periodRange(now, p.period);
  const today = wibDate(now);
  return withMart({ sub, client: access.client }, async (c, env) => {
    const P = [env, r.from, r.to];
    const LF = `o.env = $1 AND o.day BETWEEN $2::date AND $3::date`;
    const [meta, k, prev, days, states, units, parts, products, payments, revenue, stock, rec] = await Promise.all([
      c.query(`SELECT max(refreshed_at) AS at FROM mart.mart_repair WHERE env = $1`, [env]),
      c.query(`SELECT count(*) FILTER (WHERE created_day BETWEEN $2::date AND $3::date)::int AS incoming,
                      count(*) FILTER (WHERE state = 'done' AND done_day BETWEEN $2::date AND $3::date)::int AS done,
                      count(*) FILTER (WHERE state IN ('confirmed', 'under_repair'))::int AS in_progress,
                      count(*) FILTER (WHERE state = 'draft')::int AS draft,
                      count(*) FILTER (WHERE state IN ('draft', 'confirmed', 'under_repair') AND schedule_day < $4::date)::int AS late,
                      percentile_cont(0.5) WITHIN GROUP (ORDER BY hours_to_done) FILTER (WHERE state = 'done' AND done_day BETWEEN $2::date AND $3::date) AS median_h,
                      count(*) FILTER (WHERE under_warranty AND created_day BETWEEN $2::date AND $3::date)::int AS warranty
                 FROM mart.mart_repair WHERE env = $1`, [...P, today]),
      c.query(`SELECT count(*)::int AS n FROM mart.mart_repair WHERE env = $1 AND created_day BETWEEN $2::date AND $3::date`, [env, r.prevFrom, r.prevTo]),
      c.query(`SELECT to_char(created_day, 'YYYY-MM-DD') AS day, count(*)::int AS orders FROM mart.mart_repair
                WHERE env = $1 AND created_day BETWEEN $2::date AND $3::date GROUP BY 1`, P),
      c.query(`SELECT state AS name, count(*)::int AS orders FROM mart.mart_repair
                WHERE env = $1 AND (created_day BETWEEN $2::date AND $3::date OR state IN ('draft', 'confirmed', 'under_repair'))
                GROUP BY 1 ORDER BY array_position(ARRAY['draft','confirmed','under_repair','done','cancel'], state)`, P),
      c.query(`SELECT unit AS name, count(*)::int AS orders FROM mart.mart_repair WHERE env = $1 AND created_day BETWEEN $2::date AND $3::date
                GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 10`, P),
      c.query(`SELECT product AS name, category AS sub, sum(qty) AS qty FROM mart.mart_repair_part
                WHERE env = $1 AND line_type = 'add' AND created_day BETWEEN $2::date AND $3::date GROUP BY 1, 2 ORDER BY 3 DESC, 1 LIMIT 10`, P),
      c.query(`SELECT l.product AS name, l.category AS sub, sum(l.qty) AS qty, ${v ? "sum(l.revenue)" : "NULL"} AS revenue
                 FROM mart.mart_sales_line l JOIN mart.mart_sales_order o ON o.client_slug = l.client_slug AND o.env = l.env
                   AND o.channel = l.channel AND o.order_id = l.order_id
                WHERE ${LF} GROUP BY 1, 2 ORDER BY ${v ? "4" : "3"} DESC NULLS LAST, 1 LIMIT 10`, P),
      c.query(`SELECT p.method AS name, count(DISTINCT p.order_id)::int AS orders, ${v ? "sum(p.amount)" : "NULL"} AS revenue
                 FROM mart.mart_sales_payment p JOIN mart.mart_sales_order o ON o.client_slug = p.client_slug AND o.env = p.env
                   AND o.channel = 'pos' AND o.order_id = p.order_id
                WHERE ${LF} GROUP BY 1 ORDER BY 2 DESC, 1`, P),
      c.query(`SELECT ${v ? "coalesce(sum(amount_total), 0)" : "NULL"} AS revenue FROM mart.mart_sales_order o WHERE ${LF}`, P),
      c.query(`SELECT product, category, qty_on_hand, min_qty, status FROM mart.mart_stock_level WHERE env = $1
                ORDER BY array_position(ARRAY['habis','menipis','aman'], status), qty_on_hand, product`, [env]),
      receivables(c, env, v, r.from, r.to, today),
    ]);
    const K = k.rows[0] ?? {};
    const stockRows: StockRow[] = stock.rows.map((x) => ({
      product: x.product, category: x.category, qty: num(x.qty_on_hand), min: x.min_qty === null ? null : num(x.min_qty), status: x.status,
    }));
    const cnt = (s: string) => stockRows.filter((x) => x.status === s).length;
    return {
      refreshedAt: meta.rows[0]?.at ?? null,
      kpi: {
        incoming: num(K.incoming), prevIncoming: num(prev.rows[0]?.n), done: num(K.done), inProgress: num(K.in_progress),
        draft: num(K.draft), late: num(K.late), warranty: num(K.warranty),
        medianHours: K.median_h === null || K.median_h === undefined ? null : Math.round(num(K.median_h) * 10) / 10,
        revenue: v ? num(revenue.rows[0]?.revenue) : null,
      },
      days: fillDays(r.from, r.to, days.rows.map((x) => ({ day: x.day, orders: num(x.orders), revenue: null })), false),
      states: states.rows.map((x) => ({ name: REPAIR_STATE_LABEL[x.name] ?? x.name, qty: 0, revenue: null, orders: num(x.orders) })),
      units: rank(units.rows, false),
      parts: rank(parts.rows, false),
      products: rank(products.rows, v),
      payments: rank(payments.rows, v),
      stock: stockRows.length ? { habis: cnt("habis"), menipis: cnt("menipis"), aman: cnt("aman"), rows: stockRows.filter((x) => x.status !== "aman").slice(0, 20) } : null,
      receivables: rec,
    };
  });
}
