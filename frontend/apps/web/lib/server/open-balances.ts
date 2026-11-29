import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { unwrap } from "./action";

/** Ids per request: each id is ~40 characters of URL, and the API refuses URLs much past 16 KB. */
const CHUNK = 150;

/**
 * What each piece of land still owes on its open bills (issued or partly paid), by land id.
 * Asks in batches so a long list (a big apartment building, a full page of land) never makes a URL the API refuses,
 * and fails loudly instead of quietly showing $0 owed.
 */
export async function openBalances(supabase: SupabaseClient, parcelIds: readonly string[]): Promise<Map<string, number>> {
  const owed = new Map<string, number>();
  const ids = [...new Set(parcelIds)];
  const batches: string[][] = [];
  for (let i = 0; i < ids.length; i += CHUNK) batches.push(ids.slice(i, i + CHUNK));
  const results = await Promise.all(
    batches.map((batch) =>
      supabase.from("invoices").select("parcel_id, balance").in("parcel_id", batch).in("status", ["issued", "partially_paid"]),
    ),
  );
  for (const res of results) {
    for (const b of (unwrap(res, "open bills") ?? []) as { parcel_id: string; balance: number }[]) {
      owed.set(b.parcel_id, (owed.get(b.parcel_id) ?? 0) + Number(b.balance));
    }
  }
  return owed;
}
