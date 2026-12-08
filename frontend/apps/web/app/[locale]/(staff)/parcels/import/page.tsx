import { PageHeader } from "@dhulka/ui/misc";
import { forbidden } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { LandImport } from "@/components/parcels/land-import";
import { requirePermission } from "@/lib/server/auth";

export async function generateMetadata() {
  const t = await getTranslations("parcels.import");
  return { title: t("title") };
}

/** Land → Import from Excel, for staff who may add land (the same as the field form). */
export default async function LandImportPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const viewer = await requirePermission(locale, "parcels.view");
  if (!viewer.can("surveys.create") && !viewer.can("applications.create")) forbidden();
  const t = await getTranslations("parcels.import");
  return (
    <>
      <PageHeader title={t("title")} description={t("body")} />
      <LandImport />
    </>
  );
}
