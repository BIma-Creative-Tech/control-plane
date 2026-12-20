import Link from "next/link";
import { Icon, type IconName } from "@/components/icon";
import { rupiah } from "@/lib/format";
import type { Receivables } from "@/server/biz-dashboard";
import type { Ranked, StockRow } from "@/server/sales-dashboard";
import { Badge, EmptyRow, Panel, ROW, TD, TH, rise, toneClass } from "../ui";
import { ColumnChart, RankBar, moneyOrDash } from "./charts";

/** Panel bersama dashboard bisnis (penjualan, jasa, bengkel): peringkat, jam ramai, stok. */
const STOCK_TONE = { habis: toneClass("danger"), menipis: toneClass("warn"), aman: toneClass("good") } as Record<string, string>;

/** Peringkat = tabel (nilai tetap terbaca tanpa grafik) + bar horizontal relatif ke baris teratas. */
export function RankPanel(props: { title: string; icon: IconName; rows: Ranked[]; v: boolean; index: number; withSub?: boolean; ordersLabel?: string; qtyLabel?: string; valueLabel?: string; aside?: React.ReactNode }) {
  const metric = (r: Ranked) => (props.v ? (r.revenue ?? 0) : props.ordersLabel ? (r.orders ?? 0) : r.qty);
  const max = Math.max(0, ...props.rows.map(metric));
  return (
    <Panel title={props.title} icon={props.icon} count={props.rows.length} className={rise(props.index)} aside={props.aside}>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted/50">
            <tr>
              <th className={TH}>{props.title}</th>
              <th className={`text-right ${TH}`}>{props.ordersLabel ? props.ordersLabel.charAt(0).toUpperCase() + props.ordersLabel.slice(1) : (props.qtyLabel ?? "Qty")}</th>
              {props.v ? <th className={`text-right ${TH}`}>{props.valueLabel ?? "Nilai"}</th> : null}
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

export function HoursPanel({ hours, v }: { hours: { hour: number; orders: number; revenue: number | null }[]; v: boolean }) {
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

export function StockPanel({ stock, index = 4 }: { stock: { habis: number; menipis: number; aman: number; rows: StockRow[] } | null; index?: number }) {
  return (
    <Panel title="Stok perlu diisi" icon="box" count={stock ? stock.habis + stock.menipis : 0} className={rise(index)}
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

/** Filter periode (satu baris di atas grafik) untuk dashboard bisnis. */
export function PeriodFilter({ base, client, period, periods }: { base: string; client: string; period: number; periods: readonly number[] }) {
  return (
    <nav aria-label="Periode" className={`inline-flex rounded-xl border bg-card p-1 text-sm ${rise(1)}`}>
      {periods.map((n) => (
        <Link key={n} href={`${base}?client=${encodeURIComponent(client)}&period=${n}`} aria-current={period === n ? "page" : undefined}
          className={`inline-flex min-h-9 items-center rounded-lg px-3 font-medium ${period === n ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`}>
          {n} hari
        </Link>
      ))}
    </nav>
  );
}

const AGING_TONE = ["good", "warn", "warn", "danger"] as const;

/** Piutang pelanggan per umur jatuh tempo (nilai hanya untuk pengguna berhak; lainnya jumlah invoice). */
export function ReceivablesPanel({ rec, v, index }: { rec: Receivables; v: boolean; index: number }) {
  const total = rec.aging.reduce((s, a) => s + (v ? (a.amount ?? 0) : a.count), 0);
  return (
    <Panel title="Piutang pelanggan" icon="money-recive" count={rec.aging.reduce((s, a) => s + a.count, 0)} className={rise(index)}
      aside={<span className="text-xs text-muted-foreground">{v ? `ditagih periode ini ${rupiah(rec.billed ?? 0)}` : `${rec.collectedCount} invoice lunas periode ini`}</span>}>
      <table className="w-full text-sm">
        <thead><tr><th className={TH}>Umur</th><th className={`text-right ${TH}`}>Invoice</th>{v ? <th className={`text-right ${TH}`}>Sisa</th> : null}<th className={`w-2/5 ${TH}`}><span className="sr-only">Porsi</span></th></tr></thead>
        <tbody>
          {total === 0 ? <EmptyRow cols={v ? 4 : 3}>Tidak ada piutang terbuka.</EmptyRow> : rec.aging.map((a, i) => (
            <tr key={a.bucket} className={ROW}>
              <td className={TD}><Badge tone={toneClass(AGING_TONE[i] ?? "warn")}>{a.bucket}</Badge></td>
              <td className={`text-right tabular-nums ${TD}`}>{a.count.toLocaleString("id-ID")}</td>
              {v ? <td className={`text-right tabular-nums ${TD}`}>{moneyOrDash(a.amount)}</td> : null}
              <td className={TD}><RankBar value={v ? (a.amount ?? 0) : a.count} max={total} label={`${a.bucket}: ${v ? rupiah(a.amount ?? 0) : `${a.count} invoice`}`} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </Panel>
  );
}

export function EmptyNote({ children }: { children: React.ReactNode }) {
  return <p className="rounded-xl border border-dashed bg-card p-6 text-sm text-muted-foreground">{children}</p>;
}
