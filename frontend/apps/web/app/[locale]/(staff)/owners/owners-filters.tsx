"use client";

import { NativeSelect } from "@dhulka/ui/form-controls";
import { Input } from "@dhulka/ui/input";
import { RowsSelect } from "@dhulka/ui/table-body";
import { useTranslations } from "next-intl";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "@/i18n/navigation";
import type { OwnerTypeChoice } from "@/lib/server/owner-types";

/** Search and type for the owners and the managers list. Choosing "Manager" opens the managers; any other type, the owners. */
export function OwnersFilters({
  q,
  type,
  types,
  stage,
  total,
}: {
  q: string;
  type: string;
  types: OwnerTypeChoice[];
  stage: string;
  total: number;
}) {
  const t = useTranslations("owners");
  const tc = useTranslations("common");
  const tm = useTranslations("managers");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [term, setTerm] = useState(q);

  const go = (next: { q?: string; type?: string }) => {
    const p = new URLSearchParams({ stage });
    const nq = next.q ?? term;
    const nt = next.type ?? type;
    if (nq) p.set("q", nq);
    if (nt && nt !== "manager") p.set("type", nt);
    start(() => router.replace(`${nt === "manager" ? "/owners/managers" : "/owners"}?${p}`));
  };
  const labelOf = (o: OwnerTypeChoice) => o.label ?? (o.value === "manager" ? t("typeManager") : t("typeNone"));

  useEffect(() => {
    if (term === q) return;
    const h = setTimeout(() => go({ q: term }), 350);
    return () => clearTimeout(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [term]);

  return (
    <div className="search-busy flex flex-wrap items-center gap-3 border-b p-3 data-[pending]:cursor-wait" data-pending={pending || undefined} aria-busy={pending || undefined}>
      <Input value={term} onChange={(e) => setTerm(e.target.value)} readOnly={pending} placeholder={t("searchPlaceholder")} className="max-w-xs" aria-label={tc("search")} />
      <div className="w-44">
        <NativeSelect disabled={pending} value={type} onChange={(e) => go({ type: e.target.value })} aria-label={t("kind")}>
          <option value="">{t("anyKind")}</option>
          {types.map((o) => (
            <option key={o.value} value={o.value}>
              {labelOf(o)}
            </option>
          ))}
        </NativeSelect>
      </div>
      <RowsSelect bar />
      <span className="ms-auto text-xs text-muted-foreground" aria-live="polite">
        {pending ? tc("loading") : type === "manager" ? tm("count", { count: total }) : t("count", { count: total })}
      </span>
    </div>
  );
}
