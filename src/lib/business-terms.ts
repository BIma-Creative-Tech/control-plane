/**
 * Istilah dashboard per jenis usaha klien (owner 2026-12-20): dashboard tidak memakai istilah satu klien ("SPK"), tetapi
 * menyesuaikan bisnis klien. `clients.industry` (migrasi 0013) → istilah untuk dokumen pesanan (sale.order terkonfirmasi)
 * dan tahap kerja (`track = 'produksi'`). Kolom/kunci teknis (`spk_no`, status `spk`, URL `/dashboard/spk`) tidak berubah.
 * Murni, diuji unit.
 */
import { INDUSTRIES, INDUSTRY_LABEL } from "@/lib/bctone-register";

/** Jenis usaha klien = industri registrasi BCTOne + `proyek` (proyek/event: order kerja, produksi, BAST). */
export const BUSINESS_TYPES = [...INDUSTRIES, "proyek"] as const;
export type BusinessType = (typeof BUSINESS_TYPES)[number];

export const BUSINESS_TYPE_LABEL: Record<BusinessType, string> = {
  ...INDUSTRY_LABEL,
  proyek: "Proyek & event (order kerja, produksi, BAST)",
};

export type BusinessTerms = {
  /** Dokumen pesanan terkonfirmasi, mis. "Pesanan", "Order Kerja". */
  order: string;
  /** Tahap kerja setelah pesanan (`track = 'produksi'`), mis. "Produksi", "Dikerjakan". */
  work: string;
  /** Serah terima (BAST) & biaya produksi/margin relevan (proyek/event, manufaktur). */
  hasBast: boolean;
  /**
   * Dashboard khusus bisnis (owner 2026-12-20): fnb/retail → Dashboard Penjualan (/dashboard/penjualan; fnb menonjolkan
   * jam ramai, retail stok), jasa → /dashboard/jasa, bengkel → /dashboard/bengkel; false = dashboard penawaran/pesanan.
   */
  board: false | "fnb" | "retail" | "jasa" | "bengkel";
};

const TERMS: Record<BusinessType, BusinessTerms> = {
  fnb: { order: "Pesanan", work: "Dikirim/Selesai", hasBast: false, board: "fnb" },
  retail: { order: "Pesanan", work: "Dikirim/Selesai", hasBast: false, board: "retail" },
  kecantikan: { order: "Pesanan", work: "Dikirim/Selesai", hasBast: false, board: false },
  lainnya: { order: "Pesanan", work: "Dikirim/Selesai", hasBast: false, board: false },
  distribusi: { order: "Sales Order", work: "Dikirim", hasBast: false, board: false },
  jasa: { order: "Order Jasa", work: "Dikerjakan", hasBast: false, board: "jasa" },
  bengkel: { order: "Order Servis", work: "Dikerjakan", hasBast: false, board: "bengkel" },
  manufaktur: { order: "Order Produksi", work: "Produksi", hasBast: false, board: false },
  hotel: { order: "Reservasi", work: "Menginap", hasBast: false, board: false },
  rental: { order: "Kontrak Sewa", work: "Disewa", hasBast: false, board: false },
  perkebunan: { order: "Sales Order", work: "Dikirim", hasBast: false, board: false },
  laundry: { order: "Order Laundry", work: "Diproses", hasBast: false, board: false },
  logistik: { order: "Order Layanan", work: "Diproses", hasBast: false, board: false },
  proyek: { order: "Order Kerja", work: "Produksi", hasBast: true, board: false },
};

export function isBusinessType(v: unknown): v is BusinessType {
  return typeof v === "string" && (BUSINESS_TYPES as readonly string[]).includes(v);
}

/** Istilah untuk jenis usaha; kosong/tidak dikenal → istilah umum (Pesanan). */
export function businessTerms(type: string | null | undefined): BusinessTerms {
  return isBusinessType(type) ? TERMS[type] : TERMS.lainnya;
}

/** Label tahap tracker (`mart_spk.tracker_stage`) dengan istilah klien. */
export function trackLabel(track: string, t: BusinessTerms): string {
  const base: Record<string, string> = {
    penawaran: "Penawaran dibuat", terkirim: "Penawaran terkirim", spk: t.order, produksi: t.work,
    ditagih: "Ditagih", lunas: "Lunas", batal: "Batal",
  };
  return base[track] ?? track;
}

/** Alur singkat untuk subjudul kartu/halaman. */
export function flowText(t: BusinessTerms): string {
  return ["Penawaran", t.order, t.work, ...(t.hasBast ? ["BAST"] : []), "Ditagih", "Lunas"].join(" → ");
}

/** Pesan isu link dokumen (custom_doc_trace) dengan istilah klien; kode tak dikenal → null (pakai label bawaan). */
export function ruleLabelFor(code: string, t: BusinessTerms): string | null {
  const o = t.order;
  const m: Record<string, string> = {
    PO_NO_PROJECT: `PO tanpa proyek ${o}`,
    PO_ORPHAN: `PO tidak tertaut ${o}`,
    MO_NO_PROJECT: `Produksi (MO) tanpa proyek ${o}`,
    PICKING_NO_PROJECT: `Pengiriman/penerimaan tanpa proyek ${o}`,
    INV_NO_SO_LINK: `Invoice tidak tertaut baris ${o}`,
    ACTIVE_UNDER_CANCELLED_SO: `Dokumen aktif di bawah ${o} batal`,
    TIMESHEET_CANCELLED_SO: `Timesheet di ${o} batal`,
  };
  return m[code] ?? null;
}

/** Halaman dashboard khusus untuk jenis usaha; null = dashboard penawaran/pesanan bawaan. */
export function boardPath(t: BusinessTerms): string | null {
  if (t.board === "fnb" || t.board === "retail") return "/dashboard/penjualan";
  if (t.board === "jasa") return "/dashboard/jasa";
  if (t.board === "bengkel") return "/dashboard/bengkel";
  return null;
}
