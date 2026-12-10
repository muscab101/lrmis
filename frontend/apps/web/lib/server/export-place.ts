import "server-only";
import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Named = { code?: string | null; name_so: string | null; name_en: string | null };

/**
 * The place a downloaded report covers, for its "About this report" panel: "District: Hodan" (or "All districts"),
 * then the section, sector and neighbourhood when one was chosen.
 */
export async function placeLines(
  locale: string,
  place: { district?: string | null; section?: string | null; sector?: string | null; neighbourhood?: string | null },
): Promise<string[]> {
  const t = await getTranslations({ locale, namespace: "reports" });
  const supabase = await createClient();
  const one = async (table: string, id?: string | null) => {
    if (!id || !UUID.test(id)) return null;
    const { data } = await supabase.from(table).select(table === "districts" ? "name_so, name_en" : "code, name_so, name_en").eq("id", id).maybeSingle();
    return (data as Named | null) ?? null;
  };
  const [d, s, k, n] = await Promise.all([
    one("districts", place.district),
    one("sections", place.section),
    one("sectors", place.sector),
    one("neighbourhoods", place.neighbourhood),
  ]);
  const nm = (x: Named) => {
    const name = (locale === "so" ? x.name_so : x.name_en) ?? x.name_en ?? "";
    return x.code && x.code !== name ? `${x.code} · ${name}` : name;
  };
  return [
    `${t("district")}: ${d ? nm(d) : t("allDistricts")}`,
    ...(s ? [`${t("section")}: ${nm(s)}`] : []),
    ...(k ? [`${t("sector")}: ${nm(k)}`] : []),
    ...(n ? [`${t("neighbourhood")}: ${nm(n)}`] : []),
  ];
}
