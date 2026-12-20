import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { datamartEnabled } from "@/db/datamart";
import { requirePermission } from "@/lib/authz";
import { rupiah, rupiahCompact } from "@/lib/format";
import { odooUrlFor } from "@/lib/odoo-links";
import { SALES_PERIODS, changeText, parseSalesParams, pctChange, salesQuery } from "@/lib/sales";
import { odooUrlFromCp, termsForClient } from "@/server/business-terms";
import { getSalesDashboard } from "@/server/sales-dashboard";
import { accessFor, listAccess } from "@/server/spk-dashboard";
import { Nav } from "../../nav";
import { ButtonLink, INPUT, PageHeader, Panel, StatCard, rise } from "../ui";
import { ColumnChart } from "./charts";
import { HoursPanel, RankPanel, StockPanel } from "./panels";

/**
 * Dashboard Penjualan (owner 2026-12-20) untuk klien fnb/retail: omzet & transaksi per hari, jam ramai, produk &
 * kategori terlaris, outlet, metode bayar, stok menipis. Data mart_sales_* (≤ ±2 menit setelah perubahan di Odoo).
 * Nilai rupiah hanya untuk pengguna berhak (manajer POS/penjualan/akuntan/admin di Odoo); lainnya melihat jumlah & qty.
 */
const HARI = new Intl.DateTimeFormat("id-ID", { day: "2-digit", month: "short", timeZone: "UTC" });
const HARI_PANJANG = new Intl.DateTimeFormat("id-ID", { weekday: "short", day: "2-digit", month: "short", timeZone: "UTC" });
const dayLabel = (d: string) => HARI.format(new Date(`${d}T00:00:00Z`));
const dayLong = (d: string) => HARI_PANJANG.format(new Date(`${d}T00:00:00Z`));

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
  const focus = terms.board === "fnb" ? "fnb" : "retail";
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
