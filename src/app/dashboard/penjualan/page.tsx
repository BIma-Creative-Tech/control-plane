import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Icon } from "@/components/icon";
import { datamartEnabled } from "@/db/datamart";
import { requirePermission } from "@/lib/authz";
import { rupiah, rupiahCompact } from "@/lib/format";
import { odooUrlFor } from "@/lib/odoo-links";
import { SALES_PERIODS, changeText, parseSalesParams, pctChange, salesQuery } from "@/lib/sales";
import { odooUrlFromCp, termsForClient } from "@/server/business-terms";
import { getSalesDashboard, type Ranked } from "@/server/sales-dashboard";
import { accessFor, listAccess } from "@/server/spk-dashboard";
import { Nav } from "../../nav";
import { Badge, ButtonLink, EmptyRow, INPUT, PageHeader, Panel, ROW, StatCard, TD, TH, rise, toneClass } from "../ui";
import { ColumnChart, RankBar, moneyOrDash } from "./charts";

/**
 * Dashboard Penjualan (owner 2026-12-20) untuk klien fnb/retail: omzet & transaksi per hari, jam ramai, produk &
 * kategori terlaris, outlet, metode bayar, stok menipis. Data mart_sales_* (≤ ±2 menit setelah perubahan di Odoo).
 * Nilai rupiah hanya untuk pengguna berhak (manajer POS/penjualan/akuntan/admin di Odoo); lainnya melihat jumlah & qty.
 */
const HARI = new Intl.DateTimeFormat("id-ID", { day: "2-digit", month: "short", timeZone: "UTC" });
const HARI_PANJANG = new Intl.DateTimeFormat("id-ID", { weekday: "short", day: "2-digit", month: "short", timeZone: "UTC" });
const dayLabel = (d: string) => HARI.format(new Date(`${d}T00:00:00Z`));
const dayLong = (d: string) => HARI_PANJANG.format(new Date(`${d}T00:00:00Z`));
const STOCK_TONE = { habis: toneClass("danger"), menipis: toneClass("warn"), aman: toneClass("good") } as Record<string, string>;

export default async function SalesDashboardPage(props: PageProps<"/dashboard/penjualan">) {
  const session = await requirePermission("dashboard:view");
  const sub = session.user?.id;
  if (!datamartEnabled() || !sub) notFound();
  const p = parseSalesParams(await props.searchParams);
  if (!p.client) {
    const all = await listAccess(sub);
    const only = all.length === 1 ? all[0] : undefined;
    if (only) redirect(`/dashboard/penjualan${salesQuery({ ...p, client: only.client })}`);
    redirect("/dashboard");
  }
  const access = await accessFor(sub, p.client);
  if (!access) redirect("/forbidden");
  const [d, terms, cpOdoo] = await Promise.all([
    getSalesDashboard(sub, access, p), termsForClient(access.client), odooUrlFromCp(access.client),
  ]);
  const odoo = odooUrlFor(access.client) ?? cpOdoo;
  const v = access.canSeeValue;
  const k = d.kpi;
  const avg = v && k.orders ? Math.round((k.revenue ?? 0) / k.orders) : null;
  const focus = terms.sales === "fnb" ? "fnb" : "retail";
  const href = (over: Parameters<typeof salesQuery>[1]) => `/dashboard/penjualan${salesQuery(p, over)}`;
  const peak = [...d.hours].sort((a, b) => b.orders - a.orders)[0];
  const empty = k.orders === 0 && d.days.every((x) => x.orders === 0);

  return (
    <>
      <Nav session={session} />
      <main className="mx-auto max-w-[1600px] space-y-5 px-4 py-6 sm:px-6">
        <PageHeader eyebrow={access.client} title="Dashboard Penjualan"
          subtitle={v ? "Omzet, transaksi, produk terlaris dan pembayaran dari kasir (POS) & pesanan" : "Jumlah transaksi dan produk terlaris (nilai rupiah khusus manajer)"}
          refreshedAt={d.refreshedAt} refreshNote="otomatis ±2 menit setelah ada perubahan di Odoo"
          actions={odoo ? <ButtonLink href={`${odoo}/odoo`} icon="export-arrow-01" primary external>Buka Odoo</ButtonLink> : null} />

        {/* Filter dalam satu baris di atas semua grafik (periode + outlet). */}
        <form method="get" action="/dashboard/penjualan" className={`flex flex-wrap items-center gap-2 ${rise(1)}`}>
          <input type="hidden" name="client" value={access.client} />
          <nav aria-label="Periode" className="inline-flex rounded-xl border bg-card p-1 text-sm">
            {SALES_PERIODS.map((n) => (
              <Link key={n} href={href({ period: n })} aria-current={p.period === n ? "page" : undefined}
                className={`inline-flex min-h-9 items-center rounded-lg px-3 font-medium ${p.period === n ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`}>
                {n} hari
              </Link>
            ))}
          </nav>
          {d.outlets.length > 1 ? (
            <>
              <input type="hidden" name="period" value={p.period} />
              <select name="outlet" defaultValue={p.outlet} aria-label="Outlet" className={INPUT}>
                <option value="">Semua outlet & kanal</option>
                {d.outlets.map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
              <button className="min-h-9 rounded-lg border px-3 text-sm font-medium hover:bg-muted">Terapkan</button>
            </>
          ) : null}
        </form>

        {empty ? (
          <p className="rounded-xl border border-dashed bg-card p-6 text-sm text-muted-foreground">
            Belum ada transaksi pada periode ini. Penjualan dari Kasir (POS) dan pesanan yang dikonfirmasi di Odoo akan tampil
            di sini otomatis.
          </p>
        ) : null}

        <section className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
          {v ? (
            <StatCard index={0} label={`Omzet ${p.period} hari`} value={rupiahCompact(k.revenue ?? 0)} title={rupiah(k.revenue ?? 0)}
              icon="wallet-money" sub={changeText(pctChange(k.revenue ?? 0, k.prevRevenue ?? 0))} />
          ) : null}
          <StatCard index={1} label="Transaksi" value={k.orders} icon="receipt-2" sub={changeText(pctChange(k.orders, k.prevOrders))} />
          {v ? (
            <StatCard index={2} label="Rata-rata per transaksi" value={rupiahCompact(avg ?? 0)} title={rupiah(avg ?? 0)} icon="shopping-cart"
              sub={k.refunds ? `refund ${rupiahCompact(k.refunds)}` : "tanpa refund"} />
          ) : null}
          <StatCard index={3} label="Hari ini" value={v ? rupiahCompact(k.todayRevenue ?? 0) : k.todayOrders} icon="calendar"
            title={v ? rupiah(k.todayRevenue ?? 0) : undefined} sub={`${k.todayOrders.toLocaleString("id-ID")} transaksi`} tone="info" />
          {!v && peak ? <StatCard index={2} label="Jam paling ramai" value={`${String(peak.hour).padStart(2, "0")}.00`} icon="clock"
            sub={`${peak.orders.toLocaleString("id-ID")} transaksi`} /> : null}
        </section>

        <Panel title={v ? "Omzet per hari" : "Transaksi per hari"} icon="chart-2" className={rise(2)}
          aside={<span className="text-xs text-muted-foreground">arahkan kursor ke batang untuk angka harian</span>}>
          <div className="p-4">
            <ColumnChart money={v} ariaLabel={v ? "Omzet per hari" : "Transaksi per hari"}
              columns={d.days.map((x) => ({
                key: x.day, label: dayLabel(x.day), value: v ? (x.revenue ?? 0) : x.orders,
                tip: `${dayLong(x.day)}: ${v ? `${rupiah(x.revenue ?? 0)} · ` : ""}${x.orders.toLocaleString("id-ID")} transaksi`,
              }))} />
          </div>
        </Panel>

        <div className="grid gap-5 xl:grid-cols-2">
          <RankPanel title="Produk terlaris" icon="status-up" rows={d.products} v={v} index={3} withSub />
          {focus === "fnb" ? <HoursPanel hours={d.hours} v={v} /> : <StockPanel stock={d.stock} />}
          <RankPanel title="Kategori" icon="category" rows={d.categories} v={v} index={4} />
          <RankPanel title="Metode pembayaran" icon="wallet-check" rows={d.payments} v={v} index={5} ordersLabel="transaksi" />
          {d.outletsRank.length > 1 ? <RankPanel title="Outlet & kanal" icon="buildings" rows={d.outletsRank} v={v} index={6} ordersLabel="transaksi" /> : null}
          {focus === "fnb" ? <StockPanel stock={d.stock} /> : <HoursPanel hours={d.hours} v={v} />}
        </div>
      </main>
    </>
  );
}

/** Peringkat = tabel (nilai tetap terbaca tanpa grafik) + bar horizontal relatif ke baris teratas. */
function RankPanel(props: { title: string; icon: Parameters<typeof Panel>[0]["icon"]; rows: Ranked[]; v: boolean; index: number; withSub?: boolean; ordersLabel?: string }) {
  const metric = (r: Ranked) => (props.v ? (r.revenue ?? 0) : props.ordersLabel ? (r.orders ?? 0) : r.qty);
  const max = Math.max(0, ...props.rows.map(metric));
  return (
    <Panel title={props.title} icon={props.icon} count={props.rows.length} className={rise(props.index)}>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted/50">
            <tr>
              <th className={TH}>{props.title}</th>
              <th className={`text-right ${TH}`}>{props.ordersLabel ? "Transaksi" : "Qty"}</th>
              {props.v ? <th className={`text-right ${TH}`}>Nilai</th> : null}
              <th className={`w-1/3 ${TH}`}><span className="sr-only">Proporsi</span></th>
            </tr>
          </thead>
          <tbody>
            {props.rows.map((r) => (
              <tr key={`${r.name}-${r.sub ?? ""}`} className={ROW}>
                <td className={TD}><div className="font-medium">{r.name}</div>{props.withSub && r.sub ? <div className="text-xs text-muted-foreground">{r.sub}</div> : null}</td>
                <td className={`text-right tabular-nums ${TD}`}>{(props.ordersLabel ? (r.orders ?? 0) : r.qty).toLocaleString("id-ID")}</td>
                {props.v ? <td className={`text-right font-semibold tabular-nums ${TD}`}>{moneyOrDash(r.revenue)}</td> : null}
                <td className={`align-middle ${TD}`}><RankBar value={metric(r)} max={max} label={`${r.name}: ${metric(r).toLocaleString("id-ID")}`} /></td>
              </tr>
            ))}
            {props.rows.length === 0 ? <EmptyRow cols={props.v ? 4 : 3}>Belum ada data</EmptyRow> : null}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

function HoursPanel({ hours, v }: { hours: { hour: number; orders: number; revenue: number | null }[]; v: boolean }) {
  const by = new Map(hours.map((h) => [h.hour, h]));
  const lo = Math.min(7, ...hours.map((h) => h.hour));
  const hi = Math.max(21, ...hours.map((h) => h.hour));
  const cols = [];
  for (let h = lo; h <= hi; h++) {
    const x = by.get(h);
    cols.push({
      key: String(h), label: `${String(h).padStart(2, "0")}`, value: x?.orders ?? 0,
      tip: `${String(h).padStart(2, "0")}.00–${String(h).padStart(2, "0")}.59: ${(x?.orders ?? 0).toLocaleString("id-ID")} transaksi${v && x ? ` · ${rupiah(x.revenue ?? 0)}` : ""}`,
    });
  }
  return (
    <Panel title="Jam ramai" icon="clock" className={rise(4)}
      aside={<span className="text-xs text-muted-foreground">jumlah transaksi per jam (WIB) selama periode</span>}>
      <div className="p-4">
        {hours.length ? <ColumnChart money={false} ariaLabel="Transaksi per jam" columns={cols} tickEvery={2} />
          : <p className="text-sm text-muted-foreground">Belum ada transaksi.</p>}
      </div>
    </Panel>
  );
}

function StockPanel({ stock }: { stock: { habis: number; menipis: number; aman: number; rows: { product: string; category: string; qty: number; min: number | null; status: string }[] } | null }) {
  return (
    <Panel title="Stok perlu diisi" icon="box" count={stock ? stock.habis + stock.menipis : 0} className={rise(4)}
      aside={stock ? <span className="text-xs text-muted-foreground">{stock.habis} habis · {stock.menipis} menipis · {stock.aman} aman</span> : null}>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted/50">
            <tr><th className={TH}>Produk</th><th className={`text-right ${TH}`}>Stok</th><th className={`text-right ${TH}`}>Minimum</th><th className={TH}>Status</th></tr>
          </thead>
          <tbody>
            {(stock?.rows ?? []).map((r) => (
              <tr key={r.product} className={ROW}>
                <td className={TD}><div className="font-medium">{r.product}</div><div className="text-xs text-muted-foreground">{r.category}</div></td>
                <td className={`text-right tabular-nums ${TD}`}>{r.qty.toLocaleString("id-ID")}</td>
                <td className={`text-right tabular-nums text-muted-foreground ${TD}`}>{r.min === null ? "—" : r.min.toLocaleString("id-ID")}</td>
                <td className={TD}>
                  <Badge tone={STOCK_TONE[r.status] ?? ""}>
                    <Icon name={r.status === "habis" ? "danger" : "warning-2"} className="mr-1 size-3.5" />{r.status === "habis" ? "Habis" : "Menipis"}
                  </Badge>
                </td>
              </tr>
            ))}
            {!stock ? <EmptyRow cols={4}>Belum ada produk berstok (aktifkan Inventory dan tandai produk &quot;dilacak stoknya&quot;).</EmptyRow>
              : stock.rows.length === 0 ? <EmptyRow cols={4}>Semua stok aman.</EmptyRow> : null}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
