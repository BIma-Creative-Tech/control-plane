import { notFound, redirect } from "next/navigation";
import { datamartEnabled } from "@/db/datamart";
import { boardPath } from "@/lib/business-terms";
import { requirePermission } from "@/lib/authz";
import { rupiah, rupiahCompact } from "@/lib/format";
import { odooUrlFor } from "@/lib/odoo-links";
import { SALES_PERIODS, parseSalesParams } from "@/lib/sales";
import { getJasaDashboard } from "@/server/biz-dashboard";
import { odooUrlFromCp, termsForClient } from "@/server/business-terms";
import { accessFor, listAccess } from "@/server/spk-dashboard";
import { Nav } from "../../nav";
import { ButtonLink, EmptyRow, PageHeader, Panel, ROW, StatCard, TD, TH, rise } from "../ui";
import { ColumnChart, RankBar } from "../penjualan/charts";
import { EmptyNote, PeriodFilter, RankPanel, ReceivablesPanel } from "../penjualan/panels";

/**
 * Dashboard Jasa (owner 2026-12-20) untuk klien jenis usaha jasa: pipeline CRM, Order Jasa, task proyek (terbuka/
 * terlambat), jam kerja (timesheet), tiket helpdesk, piutang. Data mart_jasa_*, mart_sales_order (kanal SO),
 * mart_biz_invoice. Nilai rupiah hanya untuk pengguna berhak; lainnya melihat jumlah & jam.
 */
const HARI = new Intl.DateTimeFormat("id-ID", { day: "2-digit", month: "short", timeZone: "UTC" });
const HARI_PANJANG = new Intl.DateTimeFormat("id-ID", { weekday: "short", day: "2-digit", month: "short", timeZone: "UTC" });
const dayLabel = (d: string) => HARI.format(new Date(`${d}T00:00:00Z`));
const dayLong = (d: string) => HARI_PANJANG.format(new Date(`${d}T00:00:00Z`));
const jam = (h: number) => `${h.toLocaleString("id-ID", { maximumFractionDigits: 1 })} jam`;

export default async function JasaDashboardPage(props: PageProps<"/dashboard/jasa">) {
  const session = await requirePermission("dashboard:view");
  const sub = session.user?.id;
  if (!datamartEnabled() || !sub) notFound();
  const p = parseSalesParams(await props.searchParams);
  if (!p.client) {
    const all = await listAccess(sub);
    const only = all.length === 1 ? all[0] : undefined;
    redirect(only ? `/dashboard/jasa?client=${only.client}` : "/dashboard");
  }
  const access = await accessFor(sub, p.client);
  if (!access) redirect("/forbidden");
  const terms = await termsForClient(access.client);
  if (terms.board !== "jasa") redirect(`${boardPath(terms) ?? "/dashboard/spk"}?client=${access.client}`);
  const [d, cpOdoo] = await Promise.all([getJasaDashboard(sub, access, p), odooUrlFromCp(access.client)]);
  const odoo = odooUrlFor(access.client) ?? cpOdoo;
  const v = access.canSeeValue;
  const k = d.kpi;
  const billablePct = k.hours ? Math.round((100 * k.billableHours) / k.hours) : 0;
  const decided = k.won + k.lost;
  const empty = !k.orders && !k.pipelineCount && !k.tasksOpen && !k.hours && !k.ticketsOpen;

  return (
    <>
      <Nav session={session} />
      <main className="mx-auto max-w-[1600px] space-y-5 px-4 py-6 sm:px-6">
        <PageHeader eyebrow={access.client} title="Dashboard Jasa"
          subtitle="Peluang penjualan, Order Jasa, progres pekerjaan, jam kerja tim, tiket pelanggan dan piutang"
          refreshedAt={d.refreshedAt} refreshNote="otomatis ±2 menit setelah ada perubahan di Odoo"
          actions={odoo ? <ButtonLink href={`${odoo}/odoo`} icon="export-arrow-01" primary external>Buka Odoo</ButtonLink> : null} />
        <PeriodFilter base="/dashboard/jasa" client={access.client} period={p.period} periods={SALES_PERIODS} />
        {empty ? <EmptyNote>Belum ada data. Peluang CRM, Order Jasa, task proyek, timesheet dan tiket helpdesk di Odoo akan tampil di sini otomatis.</EmptyNote> : null}

        <section className="grid grid-cols-2 gap-2.5 md:grid-cols-3 xl:grid-cols-6">
          <StatCard index={0} label={`Order Jasa ${p.period} hari`} value={v ? rupiahCompact(k.orderValue ?? 0) : k.orders} icon="receipt-2"
            title={v ? rupiah(k.orderValue ?? 0) : undefined} sub={`${k.orders.toLocaleString("id-ID")} order dikonfirmasi`} />
          <StatCard index={1} label="Pipeline terbuka" value={v ? rupiahCompact(k.pipelineValue ?? 0) : k.pipelineCount} icon="presention-chart"
            title={v ? rupiah(k.pipelineValue ?? 0) : undefined}
            sub={`${k.pipelineCount} peluang · menang ${k.won}${decided ? ` (${Math.round((100 * k.won) / decided)}%)` : ""}`} />
          <StatCard index={2} label="Task terbuka" value={k.tasksOpen} icon="task-square"
            sub={k.tasksOverdue ? `${k.tasksOverdue} lewat tenggat` : "semua sesuai tenggat"} tone={k.tasksOverdue ? "warn" : "good"} />
          <StatCard index={3} label="Jam kerja" value={jam(k.hours)} icon="clock" sub={`${billablePct}% bisa ditagih`} />
          <StatCard index={4} label="Tiket terbuka" value={k.ticketsOpen} icon="people"
            sub={k.ticketsSlaFailed ? `${k.ticketsSlaFailed} melewati SLA` : "SLA aman"} tone={k.ticketsSlaFailed ? "danger" : "good"} />
          <StatCard index={5} label="Piutang jatuh tempo" value={v ? rupiahCompact(d.receivables.overdue ?? 0) : d.receivables.overdueCount} icon="money-recive"
            title={v ? rupiah(d.receivables.overdue ?? 0) : undefined} sub={`${d.receivables.overdueCount} invoice lewat jatuh tempo`}
            tone={d.receivables.overdueCount ? "warn" : "good"} />
        </section>

        <Panel title="Jam kerja per hari" icon="chart-2" className={rise(2)}
          aside={<span className="text-xs text-muted-foreground">arahkan kursor ke batang untuk rincian harian</span>}>
          <div className="p-4">
            <ColumnChart money={false} ariaLabel="Jam kerja per hari"
              columns={d.hoursDays.map((x) => ({
                key: x.day, label: dayLabel(x.day), value: x.hours, muted: x.hours === 0,
                tip: `${dayLong(x.day)}: ${jam(x.hours)} (${jam(x.billable)} bisa ditagih)`,
              }))} />
          </div>
        </Panel>

        <div className="grid gap-5 xl:grid-cols-2">
          <Panel title="Proyek: progres task" icon="task-square" count={d.projects.length} className={rise(3)}>
            <table className="w-full text-sm">
              <thead><tr>
                <th className={TH}>Proyek</th><th className={`text-right ${TH}`}>Terbuka</th><th className={`text-right ${TH}`}>Terlambat</th>
                <th className={`text-right ${TH}`}>Selesai</th><th className={`w-1/4 ${TH}`}>Jam aktual / rencana</th>
              </tr></thead>
              <tbody>
                {d.projects.length === 0 ? <EmptyRow cols={5}>Belum ada task proyek.</EmptyRow> : d.projects.map((r) => (
                  <tr key={r.project} className={ROW}>
                    <td className={`${TD} font-medium`}>{r.project}</td>
                    <td className={`text-right tabular-nums ${TD}`}>{r.open}</td>
                    <td className={`text-right tabular-nums ${TD} ${r.overdue ? "font-semibold text-red-700 dark:text-red-300" : "text-muted-foreground"}`}>{r.overdue}</td>
                    <td className={`text-right tabular-nums ${TD}`}>{r.done}</td>
                    <td className={TD}>
                      <div className="flex items-center gap-2">
                        <RankBar value={Math.min(r.effective, Math.max(r.allocated, r.effective))} max={Math.max(r.allocated, r.effective)}
                          label={`${r.project}: ${jam(r.effective)} dari ${jam(r.allocated)}`} />
                        <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">{Math.round(r.effective)}/{Math.round(r.allocated)}</span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
          <RankPanel title="Pipeline per tahap" icon="presention-chart" rows={d.pipeline} v={v} index={4} ordersLabel="peluang" valueLabel="Nilai peluang" />
          <RankPanel title="Jam kerja per orang" icon="user-tag" rows={d.people} v={false} index={5} qtyLabel="Jam" withSub />
          <RankPanel title="Tiket terbuka per tahap" icon="people" rows={d.tickets.byStage} v={false} index={6} ordersLabel="tiket"
            aside={<span className="text-xs text-muted-foreground">
              {d.tickets.created} masuk · {d.tickets.closed} selesai{d.tickets.avgHoursClose !== null ? ` · rata-rata ${jam(d.tickets.avgHoursClose)}` : ""}
            </span>} />
          <ReceivablesPanel rec={d.receivables} v={v} index={7} />
        </div>
      </main>
    </>
  );
}
