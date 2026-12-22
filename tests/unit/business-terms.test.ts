import { describe, expect, it } from "vitest";
import { INDUSTRIES } from "@/lib/bctone-register";
import {
  BUSINESS_TYPES, BUSINESS_TYPE_LABEL, businessTerms, flowText, isBusinessType, ruleLabelFor, trackLabel,
} from "@/lib/business-terms";
import { formSchemas } from "@/lib/job-forms";
import { MODEL_LABEL, RULE_LABEL } from "@/lib/doc-trace";
import { TRACK_LABEL } from "@/lib/format";

// Owner 2026-12-20: dashboard memakai istilah sesuai jenis usaha klien, bukan istilah satu klien ("SPK").
describe("business-terms", () => {
  it("tabel istilah per jenis usaha (keputusan owner)", () => {
    const order = Object.fromEntries(BUSINESS_TYPES.map((b) => [b, businessTerms(b).order]));
    expect(order).toEqual({
      fnb: "Pesanan", retail: "Pesanan", kecantikan: "Pesanan", lainnya: "Pesanan", distribusi: "Sales Order",
      jasa: "Order Jasa", bengkel: "Order Servis", manufaktur: "Order Produksi", proyek: "Order Kerja",
      hotel: "Reservasi", rental: "Kontrak Sewa", perkebunan: "Sales Order", laundry: "Order Laundry", logistik: "Order Layanan",
    });
    expect(flowText(businessTerms("rental"))).toBe("Penawaran → Kontrak Sewa → Disewa → Ditagih → Lunas");
    expect(flowText(businessTerms("proyek"))).toBe("Penawaran → Order Kerja → Produksi → BAST → Ditagih → Lunas");
    expect(flowText(businessTerms("retail"))).toBe("Penawaran → Pesanan → Dikirim/Selesai → Ditagih → Lunas");
    expect(flowText(businessTerms("bengkel"))).toBe("Penawaran → Order Servis → Dikerjakan → Ditagih → Lunas");
    expect(BUSINESS_TYPES.filter((b) => businessTerms(b).hasBast)).toEqual(["proyek"]);
  });

  it("jenis usaha = industri registrasi + proyek; null/tak dikenal → istilah umum", () => {
    expect(BUSINESS_TYPES).toEqual([...INDUSTRIES, "proyek"]);
    for (const b of BUSINESS_TYPES) expect(BUSINESS_TYPE_LABEL[b]).toBeTruthy();
    expect(businessTerms(null)).toEqual(businessTerms("lainnya"));
    expect(businessTerms("spk")).toEqual(businessTerms("lainnya"));
    expect(isBusinessType("proyek")).toBe(true);
    expect(isBusinessType("")).toBe(false);
  });

  it("label tahap tracker & isu memakai istilah klien", () => {
    const t = businessTerms("jasa");
    expect(trackLabel("spk", t)).toBe("Order Jasa");
    expect(trackLabel("produksi", t)).toBe("Dikerjakan");
    expect(trackLabel("lunas", t)).toBe("Lunas");
    expect(trackLabel("x", t)).toBe("x");
    expect(ruleLabelFor("PO_ORPHAN", businessTerms("proyek"))).toBe("PO tidak tertaut Order Kerja");
    expect(ruleLabelFor("ZERO_BILL", t)).toBeNull();
  });

  it("label bawaan tidak lagi memakai SPK", () => {
    const all = [...Object.values(TRACK_LABEL), ...Object.values(RULE_LABEL), ...Object.values(MODEL_LABEL)];
    expect(all.filter((v) => /\bSPK\b/.test(v))).toEqual([]);
  });

  it("form jenis usaha: hanya nilai daftar atau kosong", () => {
    const id = "6f1c2b9e-3c4d-4e5f-8a9b-0c1d2e3f4a5b";
    expect(formSchemas.setClientIndustry.safeParse({ clientId: id, industry: "proyek" }).success).toBe(true);
    expect(formSchemas.setClientIndustry.safeParse({ clientId: id, industry: "" }).success).toBe(true);
    expect(formSchemas.setClientIndustry.safeParse({ clientId: id, industry: "spk" }).success).toBe(false);
    expect(formSchemas.setClientIndustry.safeParse({ clientId: id, industry: "jasa", x: 1 }).success).toBe(false);
  });
});
