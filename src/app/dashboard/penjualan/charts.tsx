import { rupiah, rupiahCompact } from "@/lib/format";
import { niceMax } from "@/lib/sales";

/**
 * Grafik Dashboard Penjualan. SVG tanpa atribut style (CSP control-plane): tinggi/lebar lewat atribut SVG, warna lewat
 * kelas fill-*. Satu seri = satu warna (fill-foreground, ikut tema terang/gelap); hover = <title> per kolom dengan
 * area hit setinggi plot. Label sumbu di HTML (viewBox preserveAspectRatio="none" akan merenggangkan teks SVG).
 */
const GROW_Y = "origin-bottom [transform-box:fill-box] motion-safe:animate-grow-y";

export type Column = { key: string; label: string; value: number; tip: string; muted?: boolean };

export function ColumnChart(props: { columns: Column[]; money: boolean; ariaLabel: string; tickEvery?: number }) {
  const max = niceMax(Math.max(0, ...props.columns.map((c) => c.value)));
  const n = Math.max(1, props.columns.length);
  const slot = 1000 / n;
  const gap = Math.min(6, slot * 0.25);
  const fmt = (x: number) => (props.money ? rupiahCompact(x) : x.toLocaleString("id-ID"));
  const every = props.tickEvery ?? Math.max(1, Math.ceil(n / 8));
  return (
    <figure className="space-y-1.5">
      <div className="flex gap-2">
        <div className="flex w-16 shrink-0 flex-col justify-between py-0 text-right text-[0.6875rem] tabular-nums text-muted-foreground" aria-hidden="true">
          <span>{fmt(max)}</span><span>{fmt(max / 2)}</span><span>0</span>
        </div>
        <svg viewBox="0 0 1000 200" preserveAspectRatio="none" className="h-44 w-full" role="img" aria-label={props.ariaLabel}>
          <line x1={0} x2={1000} y1={0.5} y2={0.5} className="stroke-border" strokeWidth={1} vectorEffect="non-scaling-stroke" />
          <line x1={0} x2={1000} y1={100} y2={100} className="stroke-border" strokeWidth={1} strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
          <line x1={0} x2={1000} y1={199.5} y2={199.5} className="stroke-muted-foreground/40" strokeWidth={1} vectorEffect="non-scaling-stroke" />
          {props.columns.map((c, i) => {
            const h = c.value > 0 ? Math.max(2, (200 * c.value) / max) : 0;
            return (
              <g key={c.key} className="group">
                <title>{c.tip}</title>
                <rect x={i * slot} y={0} width={slot} height={200} className="fill-transparent group-hover:fill-muted/60" />
                <rect x={i * slot + gap / 2} y={200 - h} width={slot - gap} height={h}
                  className={`${c.muted ? "fill-muted-foreground/45" : "fill-foreground"} ${GROW_Y} group-hover:fill-primary`} />
              </g>
            );
          })}
        </svg>
      </div>
      <div className="flex pl-[4.5rem] text-[0.6875rem] tabular-nums text-muted-foreground" aria-hidden="true">
        {props.columns.map((c, i) => (
          <span key={c.key} className="min-w-0 flex-1 truncate text-center">{i % every === 0 ? c.label : ""}</span>
        ))}
      </div>
    </figure>
  );
}

/** Bar horizontal satu baris (peringkat): lebar relatif ke nilai teratas. */
export function RankBar(props: { value: number; max: number; label: string }) {
  const w = props.max > 0 ? Math.max(3, (200 * props.value) / props.max) : 0;
  return (
    <svg viewBox="0 0 200 8" preserveAspectRatio="none" className="h-2 w-full" role="img" aria-label={props.label}>
      <rect x={0} y={0} width={200} height={8} rx={4} className="fill-muted" />
      <rect x={0} y={0} width={w} height={8} rx={4} className="fill-foreground origin-left [transform-box:fill-box] motion-safe:animate-grow-x" />
    </svg>
  );
}

export const moneyOrDash = (v: number | null) => (v === null ? "—" : rupiah(v));
