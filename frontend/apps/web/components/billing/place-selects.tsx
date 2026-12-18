"use client";

import { NativeSelect } from "@dhulka/ui/form-controls";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { placeOptionsAction } from "@/app/[locale]/(staff)/billing/actions";

type Place = { id: string; code?: string | null; name_so: string | null; name_en: string | null };
type Level = "district" | "section" | "sector" | "neighbourhood";
const ORDER: Level[] = ["district", "section", "sector", "neighbourhood"];
const KEY = { section: "s", sector: "k", neighbourhood: "n" } as const;

/**
 * Filter form fields: a district, then its sections, then a section's sectors, then a sector's neighbourhoods. Each
 * appears once the place above it is chosen; changing one clears the ones below. Sent as district, section, sector
 * and neighbourhood.
 */
export function PlaceSelects({
  districts,
  initial,
  initialOptions,
  districtLabel,
  anyDistrict,
}: {
  districts: Place[];
  initial: Partial<Record<Level, string>>;
  initialOptions: { section: Place[]; sector: Place[]; neighbourhood: Place[] };
  districtLabel: string;
  anyDistrict: string;
}) {
  const t = useTranslations("billing.placeFilter");
  const locale = useLocale();
  const [value, setValue] = useState<Partial<Record<Level, string>>>(initial);
  const [options, setOptions] = useState<Record<Level, Place[]>>({ district: districts, ...initialOptions });
  const label = (p: Place) => {
    const name = (locale === "so" ? p.name_so : p.name_en) ?? "";
    return p.code && p.code !== name ? `${p.code} · ${name}` : name;
  };

  async function pick(level: Level, id: string) {
    const i = ORDER.indexOf(level);
    const below = ORDER.slice(i + 1);
    setValue((v) => ({ ...Object.fromEntries(ORDER.slice(0, i).map((l) => [l, v[l]])), [level]: id || undefined }));
    setOptions((o) => ({ ...o, ...Object.fromEntries(below.map((l) => [l, []])) }));
    const next = below[0];
    if (!id || !next) return;
    const res = await placeOptionsAction({ level: KEY[next as keyof typeof KEY], parent: id });
    if (res.ok) setOptions((o) => ({ ...o, [next]: res.data }));
  }

  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {ORDER.map((level) =>
        level === "district" || value[ORDER[ORDER.indexOf(level) - 1]!] ? (
          <label key={level} className="grid gap-1 text-sm">
            <span className="text-xs text-muted-foreground">{level === "district" ? districtLabel : t(KEY[level as keyof typeof KEY])}</span>
            <NativeSelect name={level} value={value[level] ?? ""} onChange={(e) => pick(level, e.target.value)} className="h-9 w-full min-w-0">
              <option value="">{level === "district" ? anyDistrict : t("all")}</option>
              {options[level].map((p) => (
                <option key={p.id} value={p.id}>
                  {label(p)}
                </option>
              ))}
            </NativeSelect>
          </label>
        ) : null,
      )}
    </div>
  );
}
