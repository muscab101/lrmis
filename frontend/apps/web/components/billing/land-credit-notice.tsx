import { Alert, Mono } from "@dhulka/ui/misc";
import { useFormatter, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import type { LandCredit } from "@/lib/server/land-credit";

/** Says in plain words that a land has credit and what the system does with it: staff have nothing to press (0388). */
export function LandCreditNotice({ credit, archived = false, className }: { credit: LandCredit; /** Demolished land gets no next bill. */ archived?: boolean; className?: string }) {
  const t = useTranslations("credit");
  const format = useFormatter();
  const usd = (n: number) => format.number(n, { style: "currency", currency: "USD" });
  return (
    <Alert tone="success" className={className} title={t("title", { amount: usd(credit.total) })}>
      <p>{credit.owed > 0 ? t("openBill", { owed: usd(credit.owed) }) : !archived && t("nextBill")}</p>
      <p className="mt-0.5 text-xs">
        {t("from")}{" "}
        {credit.receipts.map((r, n) => (
          <span key={r.id}>
            {n > 0 && ", "}
            <Link href={`/payments/${r.id}`} className="hover:text-primary underline underline-offset-2">
              <Mono>{r.receipt_no}</Mono>
            </Link>{" "}
            ({usd(r.amount)})
          </span>
        ))}
      </p>
    </Alert>
  );
}
