"use client";

import { Button } from "@dhulka/ui/button";
import { NativeSelect } from "@dhulka/ui/form-controls";
import { Input } from "@dhulka/ui/input";
import { Label } from "@dhulka/ui/label";
import { toast } from "@dhulka/ui/toaster";
import { FilePlus2 } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useId, useState } from "react";
import { createSingleInvoiceAction } from "@/app/[locale]/(staff)/billing/actions";
import { FormDialog } from "@/components/forms/form-dialog";
import { useRouter } from "@/i18n/navigation";

/** Billing runs: a button that opens the form to make the yearly tax bill of one land — choose the year, type the PUN. */
export function SingleInvoice({ years }: { years: number[] }) {
  const t = useTranslations("billing.single");
  const format = useFormatter();
  const router = useRouter();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(String(years[0]));
  const [pun, setPun] = useState("");

  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        <FilePlus2 aria-hidden />
        {t("title")}
      </Button>
      {open && (
        <FormDialog
          open
          onOpenChange={(o) => !o && setOpen(false)}
          title={t("title")}
          description={t("hint")}
          confirmLabel={t("make")}
          submit={() => createSingleInvoiceAction({ pun: pun.trim(), year: Number(year) })}
          onDone={(d) => {
            const bill = d as { id: string; number: string; total: number };
            toast.success(t("made", { number: bill.number, total: format.number(Number(bill.total), { style: "currency", currency: "USD" }) }));
            setOpen(false);
            setPun("");
            router.push(`/invoices/${bill.id}`);
          }}
        >
          {(fe) => (
            <>
              <div className="space-y-1.5">
                <Label htmlFor={`${id}-year`}>{t("year")}</Label>
                <NativeSelect id={`${id}-year`} value={year} onChange={(e) => setYear(e.target.value)}>
                  {years.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`${id}-pun`}>PUN</Label>
                <Input id={`${id}-pun`} value={pun} onChange={(e) => setPun(e.target.value)} placeholder={t("punPlaceholder")} className="font-mono" autoComplete="off" autoFocus aria-invalid={!!fe("pun")} />
                {fe("pun") && <p className="text-destructive text-sm">{fe("pun")}</p>}
              </div>
            </>
          )}
        </FormDialog>
      )}
    </>
  );
}
