import { Card, CardContent, CardHeader, CardTitle } from "@dhulka/ui/card";
import { Mono } from "@dhulka/ui/misc";
import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { listInvoices, recurringFeeTypes } from "@/lib/server/billing";
import { createClient } from "@/lib/supabase/server";
import { NewFeeInvoiceButton } from "./invoice-actions";
import { InvoiceStatusBadge } from "./status";

/** Invoices of one parcel (server component for the parcel page). */
export async function ParcelInvoices({ parcelId, canCreate }: { parcelId: string; canCreate: boolean }) {
  const t = await getTranslations("billing");
  const format = await getFormatter();
  const lang = await getLocale();
  const supabase = await createClient();
  const [{ rows }, fees, credits] = await Promise.all([
    listInvoices({ filter: "any", q: "", parcelId }),
    canCreate ? recurringFeeTypes() : [],
    // Money paid over and kept for the owner: the land's next tax bill takes it by itself (0336).
    supabase.from("payments").select("id, receipt_no, unallocated").eq("parcel_id", parcelId).eq("status", "completed").gt("unallocated", 0).order("received_at"),
  ]);
  const creditRows = (credits.data ?? []) as { id: string; receipt_no: string; unallocated: number }[];
  const credit = creditRows.reduce((s, c) => s + Number(c.unallocated), 0);
  const usd = (n: number) => format.number(Number(n), { style: "currency", currency: "USD" });
  const owed = rows.filter((r) => r.status === "issued" || r.status === "partially_paid").reduce((s, r) => s + Number(r.balance), 0);
  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div>
          <CardTitle className="text-base">{t("invoicesTitle")}</CardTitle>
          <p className="text-sm text-muted-foreground">{t("parcelOwed", { amount: usd(owed) })}</p>
          {credit > 0 && (
            <p className="text-sm text-success">
              {t("parcelCredit", { amount: usd(credit) })}{" "}
              {creditRows.map((c, n) => (
                <span key={c.id}>
                  {n > 0 && ", "}
                  <Link href={`/payments/${c.id}`} className="hover:text-primary underline-offset-2 hover:underline">
                    <Mono>{c.receipt_no}</Mono>
                  </Link>
                </span>
              ))}
            </p>
          )}
        </div>
        {canCreate && <NewFeeInvoiceButton parcelId={parcelId} feeTypes={fees} />}
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("noInvoicesParcel")}</p>
        ) : (
          <ul className="divide-y rounded-md border text-sm">
            {rows.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                <Link href={`/invoices/${i.id}`} className="hover:text-primary">
                  <Mono>{i.number}</Mono>
                  <span className="ms-2 text-muted-foreground">
                    {i.fee_type ? (lang === "so" ? i.fee_type.name_so : i.fee_type.name_en) : ""} {i.period}
                  </span>
                </Link>
                <span className="flex items-center gap-2">
                  <span className="tabular-nums">{usd(i.balance)}</span>
                  <InvoiceStatusBadge status={i.status} dueDate={i.due_date} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
