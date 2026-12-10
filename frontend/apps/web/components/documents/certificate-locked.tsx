import { EyeOff } from "lucide-react";
import { useTranslations } from "next-intl";

/**
 * In place of the certificate or ID card for people who may print it but not see it (no "See certificate" /
 * "See ID card" power): they still send it to the printer.
 */
export function CertificateLocked({ serial, kind = "certificate" }: { serial: string; kind?: "certificate" | "card" }) {
  const t = useTranslations("documents");
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-2 rounded-lg border bg-white px-6 py-10 text-center dark:bg-neutral-950">
      <EyeOff className="text-muted-foreground size-7" aria-hidden />
      <p className="text-sm font-semibold">{t(kind === "card" ? "cardLockedTitle" : "lockedTitle", { serial })}</p>
      <p className="text-muted-foreground text-sm">{t(kind === "card" ? "cardLockedBody" : "lockedBody")}</p>
    </div>
  );
}
