import "server-only";
import { inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { clients } from "@/db/schema";
import { businessTerms, type BusinessTerms } from "@/lib/business-terms";
import { logger } from "@/lib/logger";

/**
 * Istilah dashboard per klien (`clients.industry`, lib/business-terms.ts). Gagal baca DB → istilah umum (dashboard tetap
 * tampil; hanya label yang generik).
 */
export async function termsForClients(slugs: readonly string[]): Promise<Map<string, BusinessTerms>> {
  const out = new Map<string, BusinessTerms>(slugs.map((s) => [s, businessTerms(null)]));
  if (slugs.length === 0) return out;
  try {
    const rows = await getDb()
      .select({ slug: clients.slug, industry: clients.industry })
      .from(clients)
      .where(inArray(clients.slug, [...slugs]));
    for (const r of rows) out.set(r.slug, businessTerms(r.industry));
  } catch (err) {
    logger.error({ err: err instanceof Error ? err.name : "unknown" }, "dashboard: baca jenis usaha klien gagal");
  }
  return out;
}

export async function termsForClient(slug: string): Promise<BusinessTerms> {
  return (await termsForClients([slug])).get(slug) ?? businessTerms(null);
}
