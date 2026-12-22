import { describe, expect, it } from "vitest";
import { BUSINESS_TYPES, boardPath, businessTerms } from "@/lib/business-terms";
import { changeText, fillDays, niceMax, parseSalesParams, pctChange, periodRange, salesQuery, wibDate } from "@/lib/sales";

// Dashboard Penjualan (owner 2026-12-20): klien fnb/retail.
describe("sales dashboard", () => {
  it("hanya fnb & retail yang punya Dashboard Penjualan", () => {
    expect(BUSINESS_TYPES.filter((b) => businessTerms(b).board)).toEqual(["fnb", "retail", "jasa", "bengkel"]);
    expect(businessTerms("fnb").board).toBe("fnb");
    expect(businessTerms(null).board).toBe(false);
    expect(BUSINESS_TYPES.map((b) => boardPath(businessTerms(b)))).toEqual([
      "/dashboard/penjualan", "/dashboard/penjualan", "/dashboard/jasa", "/dashboard/bengkel", null, null, null, null,
      null, null, null, null, null, null]);
  });

  it("parameter: periode 7/30/90 (default 30), slug ber-tanda hubung, outlet aman", () => {
    expect(parseSalesParams({ client: "bctone-uji", period: "7" })).toEqual({ client: "bctone-uji", period: 7, outlet: "" });
    expect(parseSalesParams({ client: "Bad Slug", period: "45" })).toEqual({ client: undefined, period: 30, outlet: "" });
    expect(parseSalesParams({ client: "x-y-z", outlet: "a\u0000b" }).outlet).toBe("");
    expect(salesQuery({ client: "bctone-uji", period: 30, outlet: "" })).toBe("?client=bctone-uji");
    expect(salesQuery({ client: "bctone-uji", period: 30, outlet: "" }, { period: 7, outlet: "Toko A" }))
      .toBe("?client=bctone-uji&period=7&outlet=Toko+A");
  });

  it("tanggal WIB dan rentang periode", () => {
    const now = new Date("2026-12-20T18:30:00Z"); // 21 Des 01.30 WIB
    expect(wibDate(now)).toBe("2026-12-21");
    expect(periodRange(now, 7)).toEqual({ from: "2026-12-15", to: "2026-12-21", prevFrom: "2026-12-08", prevTo: "2026-12-14" });
  });

  it("deret harian lengkap; tanpa hak nilai → revenue null", () => {
    const rows = [{ day: "2026-12-02", revenue: 5000, orders: 2 }];
    expect(fillDays("2026-12-01", "2026-12-03", rows, true)).toEqual([
      { day: "2026-12-01", revenue: 0, orders: 0 }, { day: "2026-12-02", revenue: 5000, orders: 2 }, { day: "2026-12-03", revenue: 0, orders: 0 },
    ]);
    expect(fillDays("2026-12-02", "2026-12-02", rows, false)).toEqual([{ day: "2026-12-02", revenue: null, orders: 2 }]);
  });

  it("perubahan % dan skala sumbu", () => {
    expect(pctChange(150, 100)).toBe(50);
    expect(pctChange(5, 0)).toBeNull();
    expect(changeText(-12.5)).toBe("-12,5% vs periode sebelumnya");
    expect(changeText(null)).toBe("belum ada pembanding");
    expect([niceMax(0), niceMax(7), niceMax(18), niceMax(2_340_000), niceMax(100)]).toEqual([1, 10, 20, 2_500_000, 100]);
  });
});
