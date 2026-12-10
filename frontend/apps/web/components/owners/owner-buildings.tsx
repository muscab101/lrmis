import { Card, CardDescription, CardHeader, CardTitle } from "@dhulka/ui/card";
import { Mono } from "@dhulka/ui/misc";
import { Building2 } from "lucide-react";
import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import type { OwnerHouse } from "@/components/owners/owner-statement";
import { ParcelStatusBadge } from "@/components/parcels/parcel-status-badge";
import { Link } from "@/i18n/navigation";

export interface BuildingBill {
  parcel_id: string;
  total: number;
  balance: number;
  created_at: string;
  fee_type: { code: string; name_so: string; name_en: string } | null;
  lines: { description: string; created_at: string }[];
}

export interface ManagedBuilding {
  id: string;
  pun: string | null;
  status: OwnerHouse["status"];
  floors: number | null;
  units: number | null;
  plot_m2: number | null;
  footprint_m2: number | null;
  neighbourhood_so: string | null;
  neighbourhood_en: string | null;
  district_so: string;
  district_en: string;
  bills: BuildingBill[];
  balance: number | undefined;
}

/**
 * Apartment buildings this person manages. They are not the person's houses (each flat has its own owner): the
 * manager pays only for the empty land around the building and the shared building space (the floor area no flat
 * covers), so each building shows those two charges.
 */
export async function OwnerBuildings({ buildings }: { buildings: ManagedBuilding[] }) {
  const t = await getTranslations("owners.buildings");
  const lang = await getLocale();
  const format = await getFormatter();
  const usd = (n: number) => format.number(Number(n), { style: "currency", currency: "USD" });
  const m2 = (n: number) => format.number(n, { maximumFractionDigits: 2 });
  return (
    <Card className="overflow-hidden">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Building2 className="size-4" aria-hidden />
          {t("title", { n: buildings.length })}
        </CardTitle>
        <CardDescription>{t("subtitle")}</CardDescription>
      </CardHeader>
      <ul className="divide-y border-t">
        {buildings.map((b) => {
          const sum = (code: string) => b.bills.filter((x) => x.fee_type?.code === code).reduce((n, x) => n + Number(x.total), 0);
          const land = sum("property_bill");
          const shared = sum("service_charge");
          const others = b.bills.filter((x) => x.fee_type?.code !== "property_bill" && x.fee_type?.code !== "service_charge");
          const open = b.plot_m2 != null && b.footprint_m2 != null ? Math.max(b.plot_m2 - b.footprint_m2, 0) : null;
          // The shared space bill explains its own m² (first line).
          const sharedLine = b.bills
            .filter((x) => x.fee_type?.code === "service_charge")
            .flatMap((x) => [...x.lines].sort((p, q) => p.created_at.localeCompare(q.created_at)).slice(0, 1))
            .map((l) => l.description)[0];
          return (
            <li key={b.id} className="px-6 py-4 text-sm">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <Link href={`/parcels/${b.id}`} className="hover:text-primary min-w-0 flex-1">
                  <Mono className="font-medium">{b.pun ?? "—"}</Mono>
                  <span className="text-muted-foreground block text-xs">
                    {[
                      lang === "so" ? b.neighbourhood_so : b.neighbourhood_en,
                      lang === "so" ? b.district_so : b.district_en,
                      b.floors != null && b.units != null ? t("size", { floors: b.floors, flats: b.units }) : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </Link>
                <ParcelStatusBadge status={b.status} />
              </div>
              <dl className="mt-3 grid gap-2 rounded-md border p-3">
                <div className="flex flex-wrap items-baseline gap-x-4">
                  <dt className="min-w-0 flex-1">
                    <span className="font-medium">{t("emptyLand")}</span>
                    {open != null && (
                      <span className="text-muted-foreground block text-xs">
                        {t("emptyLandHow", { open: m2(open), plot: m2(b.plot_m2!), flats: m2(b.footprint_m2!) })}
                      </span>
                    )}
                  </dt>
                  <dd className="tabular-nums">{usd(land)}</dd>
                </div>
                <div className="flex flex-wrap items-baseline gap-x-4">
                  <dt className="min-w-0 flex-1">
                    <span className="font-medium">{t("sharedSpace")}</span>
                    <span className="text-muted-foreground block text-xs">{sharedLine ?? t("sharedNone")}</span>
                  </dt>
                  <dd className="tabular-nums">{usd(shared)}</dd>
                </div>
                {others.map((x, i) => (
                  <div key={i} className="flex flex-wrap items-baseline gap-x-4">
                    <dt className="min-w-0 flex-1 font-medium">{lang === "so" ? x.fee_type?.name_so : x.fee_type?.name_en}</dt>
                    <dd className="tabular-nums">{usd(Number(x.total))}</dd>
                  </div>
                ))}
                <div className="flex flex-wrap items-baseline gap-x-4 border-t pt-2">
                  <dt className="min-w-0 flex-1 font-semibold">{t("stillOwed")}</dt>
                  <dd className={`tabular-nums font-semibold ${Number(b.balance ?? 0) > 0 ? "text-danger" : "text-success"}`}>
                    {Number(b.balance ?? 0) > 0 ? usd(Number(b.balance)) : t("paidUp")}
                  </dd>
                </div>
              </dl>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
