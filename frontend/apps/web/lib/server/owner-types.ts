import "server-only";
import type { Viewer } from "@/lib/server/auth";
import { createClient } from "@/lib/supabase/server";

export interface OwnerTypeChoice {
  /** The type's id; "none" = owners with no type yet; "manager" = the building managers' page. */
  value: string;
  label: string | null;
}

/** The Owners page's type list: the names on Valuation → Owner types that are switched on (and the one chosen now). */
export async function ownerTypeChoices(viewer: Viewer, lang: string, chosen = ""): Promise<OwnerTypeChoice[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("owner_types").select("*").order("sort").order("name_en");
  const types = (data ?? []) as { id: string; code?: string | null; name_so: string; name_en: string; active: boolean }[];
  const list: OwnerTypeChoice[] = types
    .filter((o) => (o.active || o.id === chosen) && o.code !== "manager")
    .map((o) => ({ value: o.id, label: lang === "so" ? o.name_so : o.name_en }));
  // Managers stay reachable even when their name is switched off or deleted there.
  if (viewer.can("managers.view")) {
    const m = types.find((o) => o.code === "manager");
    list.push({ value: "manager", label: m ? (lang === "so" ? m.name_so : m.name_en) : null });
  }
  return [...list, { value: "none", label: null }];
}
