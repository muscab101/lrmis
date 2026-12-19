import { getTranslations } from "next-intl/server";
import { TabCount, tabClass } from "@/components/shell/tabs";
import { Link } from "@/i18n/navigation";
import type { Viewer } from "@/lib/server/auth";
import { parcelStageCounts } from "@/lib/server/parcels";
import { createClient } from "@/lib/supabase/server";

/** Owners: Partial registration · Registered, as tabs under the page title (none chosen on the managers list, which has both). */
export async function OwnersTabs({ viewer, active, type }: { viewer: Viewer; active: "draft" | "registered" | null; type?: string }) {
  const t = await getTranslations("owners");
  const supabase = await createClient();
  const count = (registered: boolean) => {
    const req = supabase.from("parties").select("id", { count: "exact", head: true }).is("deleted_at", null);
    return registered ? req.not("registered_at", "is", null) : req.is("registered_at", null);
  };
  const [drafts, registered] = await Promise.all([
    count(false),
    count(true),
  ]);
  const stageHref = (stage: string) => `/owners?${new URLSearchParams({ stage, ...(type ? { type } : {}) })}`;
  return (
    <nav className="flex flex-wrap gap-5 text-sm" aria-label={t("stages")}>
      <Link href={stageHref("draft")} aria-current={active === "draft" ? "page" : undefined} className={tabClass(active === "draft")}>
        {t("stage_draft")} <TabCount n={drafts.count ?? 0} />
      </Link>
      {viewer.can("owners.registered") && (
        <Link href={stageHref("registered")} aria-current={active === "registered" ? "page" : undefined} className={tabClass(active === "registered")}>
          {t("stage_registered")} <TabCount n={registered.count ?? 0} />
        </Link>
      )}
    </nav>
  );
}

/** Parcels: Partial registration · Registered · Apartments, as tabs under the page title. */
export async function ParcelsTabs({
  viewer,
  active,
  query = {},
}: {
  viewer: Viewer;
  active: "draft" | "registered" | "apartments";
  /** Search and neighbourhood kept when moving between Partial and Registered. */
  query?: Record<string, string>;
}) {
  const t = await getTranslations("parcels");
  const tn = await getTranslations("nav.items");
  const supabase = await createClient();
  const [counts, flats] = await Promise.all([
    parcelStageCounts(),
    supabase.from("parcels").select("id", { count: "exact", head: true }).is("deleted_at", null).eq("layout", "flats"),
  ]);
  const href = (stage: string) => `/parcels?${new URLSearchParams({ stage, ...query })}`;
  return (
    <nav className="flex flex-wrap gap-5 text-sm" aria-label={t("stages")}>
      <Link href={href("draft")} aria-current={active === "draft" ? "page" : undefined} className={tabClass(active === "draft")}>
        {t("stage_draft")} <TabCount n={counts.draft} />
      </Link>
      {viewer.can("parcels.registered") && (
        <Link href={href("registered")} aria-current={active === "registered" ? "page" : undefined} className={tabClass(active === "registered")}>
          {t("stage_registered")} <TabCount n={counts.registered} />
        </Link>
      )}
      {viewer.can("apartments.view") && (
        <Link href="/apartments" aria-current={active === "apartments" ? "page" : undefined} className={tabClass(active === "apartments")}>
          {tn("apartments")} <TabCount n={flats.count ?? 0} />
        </Link>
      )}
    </nav>
  );
}
