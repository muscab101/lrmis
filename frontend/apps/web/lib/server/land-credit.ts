import "server-only";
import { createClient } from "@/lib/supabase/server";

/** Money paid over on a land and kept for it: the next tax bill takes it by itself (0336). */
export interface LandCredit {
  total: number;
  receipts: { id: string; receipt_no: string; amount: number }[];
  /** What the land's open tax bills still need: the credit is used on them by itself, every night (0388). */
  owed: number;
}

/** The land's credit, or null when it has none (or the viewer may not see payments). */
export async function landCredit(parcelId: string): Promise<LandCredit | null> {
  const supabase = await createClient();
  const [paid, open] = await Promise.all([
    supabase.from("payments").select("id, receipt_no, unallocated").eq("parcel_id", parcelId).eq("status", "completed").gt("unallocated", 0).order("received_at"),
    supabase.from("invoices").select("balance, fee_type:fee_types!inner(code)").eq("parcel_id", parcelId).in("status", ["issued", "partially_paid"]).gt("balance", 0).in("fee_type.code", ["property_bill", "property_tax"]),
  ]);
  const receipts = ((paid.data ?? []) as { id: string; receipt_no: string; unallocated: number }[]).map((r) => ({
    id: r.id,
    receipt_no: r.receipt_no,
    amount: Number(r.unallocated),
  }));
  if (!receipts.length) return null;
  const sum = (n: number[]) => Math.round(n.reduce((a, b) => a + b, 0) * 100) / 100;
  return {
    total: sum(receipts.map((r) => r.amount)),
    receipts,
    owed: sum(((open.data ?? []) as { balance: number }[]).map((i) => Number(i.balance))),
  };
}

/** Credit per land, for the owner's portal (the database only shows payments on land they own). */
export async function creditByLand(parcelIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!parcelIds.length) return out;
  const supabase = await createClient();
  const { data } = await supabase.from("payments").select("parcel_id, unallocated").in("parcel_id", parcelIds).eq("status", "completed").gt("unallocated", 0);
  for (const r of (data ?? []) as { parcel_id: string; unallocated: number }[])
    out.set(r.parcel_id, Math.round(((out.get(r.parcel_id) ?? 0) + Number(r.unallocated)) * 100) / 100);
  return out;
}
