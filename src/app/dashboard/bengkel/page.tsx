import { notFound, redirect } from "next/navigation";
import { datamartEnabled } from "@/db/datamart";
import { boardPath } from "@/lib/business-terms";
import { requirePermission } from "@/lib/authz";
import { rupiah, rupiahCompact } from "@/lib/format";
import { odooUrlFor } from "@/lib/odoo-links";
import { SALES_PERIODS, changeText, parseSalesParams, pctChange } from "@/lib/sales";
import { getBengkelDashboard } from "@/server/biz-dashboard";
import { odooUrlFromCp, termsForClient } from "@/server/business-terms";
import { accessFor, listAccess } from "@/server/spk-dashboard";
import { Nav } from "../../nav";
import { ButtonLink, PageHeader, Panel, StatCard, rise } from "../ui";
import { ColumnChart } from "../penjualan/charts";
import { EmptyNote, PeriodFilter, RankPanel, ReceivablesPanel, StockPanel } from "../penjualan/panels";

/**
 * Dashboard Bengkel (owner 2026-12-20) untuk klien jenis usaha bengkel/servis: Order Servis masuk/selesai/dikerjakan,
 * durasi pengerjaan, unit & suku cadang terbanyak, penjualan (servis + kasir), stok suku cadang, piutang.
 * Data mart_repair*, mart_sales_*, mart_stock_level, mart_biz_invoice. Nilai rupiah hanya untuk pengguna berhak.
 */
const HARI = new Intl.DateTimeFormat("id-ID", { day: "2-digit", month: "short", timeZone: "UTC" });
const HARI_PANJANG = new Intl.DateTimeFormat("id-ID", { weekday: "short", day: "2-digit", month: "short", timeZone: "UTC" });
const dayLabel = (d: string) => HARI.format(new Date(`${d}T00:00:00Z`));
const dayLong = (d: string) => HARI_PANJANG.format(new Date(`${d}T00:00:00Z`));
const durasi = (h: number) => (h < 24 ? `${h.toLocaleString("id-ID", { maximumFractionDigits: 1 })} jam` : `${(h / 24).toLocaleString("id-ID", { maximumFractionDigits: 1 })} hari`);

export default async function BengkelDashboardPage(props: PageProps<"/dashboard/bengkel">) {
  const session = await requirePermission("dashboard:view");
  const sub = session.user?.id;
  if (!datamartEnabled() || !sub) notFound();
  const p = parseSalesParams(await props.searchParams);
  if (!p.client) {
    const all = await listAccess(sub);
    const only = all.length === 1 ? all[0] : undefined;
    redirect(only ? `/dashboard/bengkel?client=${only.client}` : "/dashboard");
  }
  const access = await accessFor(sub, p.client);
  if (!access) redirect("/forbidden");
  const terms = await termsForClient(access.client);
  if (terms.board !== "bengkel") redirect(`${boardPath(terms) ?? "/dashboard/spk"}?client=${access.client}`);
  const [d, cpOdoo] = await Promise.all([getBengkelDashboard(sub, access, p), odooUrlFromCp(access.client)]);
  const odoo = odooUrlFor(access.client) ?? cpOdoo;
  const v = access.canSeeValue;
  const k = d.kpi;
  const empty = !k.incoming && !k.inProgress && !k.draft && d.products.length === 0;

  return (
    <>
      <Nav session={session} />
      <main className="mx-auto max-w-[1600px] space-y-5 px-4 py-6 sm:px-6">
        <PageHeader eyebrow={access.client} title="Dashboard Bengkel"
          subtitle="Order Servis masuk & selesai, lama pengerjaan, suku cadang, penjualan kasir, stok dan piutang"
          refreshedAt={d.refreshedAt} refreshNote="otomatis ±2 menit setelah ada perubahan di Odoo"
          actions={odoo ? <ButtonLink href={`${odoo}/odoo`} icon="export-arrow-01" primary external>Buka Odoo</ButtonLink> : null} />
        <PeriodFilter base="/dashboard/bengkel" client={access.client} period={p.period} periods={SALES_PERIODS} />
        {empty ? <EmptyNote>Belum ada data. Order Servis (Perbaikan), penjualan kasir dan stok suku cadang di Odoo akan tampil di sini otomatis.</EmptyNote> : null}

        <section className="grid grid-cols-2 gap-2.5 md:grid-cols-3 xl:grid-cols-6">
          <StatCard index={0} label={`Order Servis ${p.period} hari`} value={k.incoming} icon="setting-4" sub={changeText(pctChange(k.incoming, k.prevIncoming))} />
          <StatCard index={1} label="Selesai" value={k.done} icon="tick-circle" tone="good"
            sub={k.medianHours !== null ? `median ${durasi(k.medianHours)} pengerjaan` : "belum ada yang selesai"} />
          <StatCard index={2} label="Sedang dikerjakan" value={k.inProgress} icon="clock" tone="info"
            sub={k.draft ? `${k.draft} menunggu konfirmasi` : "tidak ada antrean baru"} />
          <StatCard index={3} label="Lewat jadwal" value={k.late} icon="warning-2" tone={k.late ? "warn" : "good"}
            sub={k.late ? "belum selesai, jadwal sudah lewat" : "semua sesuai jadwal"} />
          {v ? (
            <StatCard index={4} label="Penjualan" value={rupiahCompact(k.revenue ?? 0)} title={rupiah(k.revenue ?? 0)} icon="wallet-money"
              sub="servis + kasir suku cadang" />
          ) : <StatCard index={4} label="Klaim garansi" value={k.warranty} icon="clipboard-tick" sub="Order Servis bergaransi" />}
          <StatCard index={5} label="Piutang jatuh tempo" value={v ? rupiahCompact(d.receivables.overdue ?? 0) : d.receivables.overdueCount} icon="money-recive"
            title={v ? rupiah(d.receivables.overdue ?? 0) : undefined} sub={`${d.receivables.overdueCount} invoice lewat jatuh tempo`}
            tone={d.receivables.overdueCount ? "warn" : "good"} />
        </section>

        <Panel title="Order Servis masuk per hari" icon="chart-2" className={rise(2)}
          aside={<span className="text-xs text-muted-foreground">arahkan kursor ke batang untuk angka harian</span>}>
          <div className="p-4">
            <ColumnChart money={false} ariaLabel="Order Servis masuk per hari"
              columns={d.days.map((x) => ({
                key: x.day, label: dayLabel(x.day), value: x.orders, muted: x.orders === 0,
                tip: `${dayLong(x.day)}: ${x.orders.toLocaleString("id-ID")} Order Servis`,
              }))} />
          </div>
        </Panel>

        <div className="grid gap-5 xl:grid-cols-2">
          <RankPanel title="Status Order Servis" icon="task-square" rows={d.states} v={false} index={3} ordersLabel="order" />
          <RankPanel title="Suku cadang terpakai" icon="box" rows={d.parts} v={false} index={4} withSub />
          <RankPanel title="Jasa & produk terlaris" icon="status-up" rows={d.products} v={v} index={5} withSub />
          <StockPanel stock={d.stock} index={6} />
          <RankPanel title="Unit yang diservis" icon="truck-fast" rows={d.units} v={false} index={7} ordersLabel="order" />
          <RankPanel title="Pembayaran kasir" icon="wallet-check" rows={d.payments} v={v} index={8} ordersLabel="transaksi" />
          <ReceivablesPanel rec={d.receivables} v={v} index={9} />
        </div>
      </main>
    </>
  );
}
