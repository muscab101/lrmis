import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ReceiptSheet } from "@/components/payments/receipt-sheet";
import { PrintButton } from "@/app/[locale]/(print)/invoices/[id]/print/print-button";
import { requirePermission } from "@/lib/server/auth";
import { getPayment } from "@/lib/server/payments";
import { createClient } from "@/lib/supabase/server";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const p = await getPayment(id);
  return { title: p?.receipt_no ?? "404" };
}

/** Narrow receipt (fits 80 mm thermal printers and A4). */
export default async function ReceiptPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<{ embed?: string }>;
}) {
  const { locale, id } = await params;
  // Shown inside the "Choose a printer" box: only the receipt.
  const embed = (await searchParams).embed === "1";
  setRequestLocale(locale);
  await requirePermission(locale, "payments.print");
  const t = await getTranslations("payments");
  const p = await getPayment(id);
  if (!p) notFound();
  // Served by: the cashier who took the payment (none for money paid online).
  const servedBy = p.created_by ? ((await (await createClient()).rpc("staff_name", { p_user: p.created_by })).data as string | null) : null;
  return (
    <div className={`min-h-dvh bg-neutral-100 print:bg-white print:py-0 ${embed ? "py-4" : "py-8"}`}>
      {!embed && (
        <div className="mx-auto mb-4 flex max-w-[80mm] justify-end print:hidden">
          <PrintButton label={t("print")} />
        </div>
      )}
      <ReceiptSheet
        r={{
          receipt_no: p.receipt_no,
          received_at: p.received_at,
          pos: p.pos?.name ?? null,
          pun: p.parcel?.pun ?? null,
          payer_name: p.payer_name,
          method: p.method,
          reference: p.reference,
          allocations: p.payment_allocations.map((a) => ({ id: a.id, number: a.invoice?.number ?? null, amount: Number(a.amount) })),
          unallocated: Number(p.unallocated),
          amount: Number(p.amount),
          currency: p.currency,
          status: p.status,
          served_by: servedBy,
        }}
      />
    </div>
  );
}
