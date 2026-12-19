"use client";

import { Button } from "@dhulka/ui/button";
import { StatusBadge } from "@dhulka/ui/badge";
import { EmptyState, Mono } from "@dhulka/ui/misc";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@dhulka/ui/table";
import { MapPinOff } from "lucide-react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import type { UnmappedLandRow } from "@/lib/server/zones";

/**
 * Remapping → No map yet: every land placed by guess (e.g. imported from Excel) in the area chosen above, and whether
 * it is already with a surveyor. Open goes to the land, where one land can be given out on its own.
 */
export function UnmappedLandTable({
  rows,
  me,
}: {
  rows: UnmappedLandRow[];
  me: string;
}) {
  const t = useTranslations("yetToRegister.unmapped");
  const locale = useLocale();
  const format = useFormatter();
  const so = locale === "so";
  return (
    <>
      {rows.length === 0 ? (
        <EmptyState icon={<MapPinOff />} title={t("empty")} description={t("emptyBody")} />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("land")}</TableHead>
              <TableHead>{t("owner")}</TableHead>
              <TableHead className="hidden md:table-cell">{t("place")}</TableHead>
              <TableHead className="hidden text-end lg:table-cell">{t("size")}</TableHead>
              <TableHead>{t("remapping")}</TableHead>
              <TableHead className="text-end">{t("actions")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody paged={false}>
            {rows.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="text-sm">
                  <Mono className="font-medium">{r.pun}</Mono>
                  {r.house_no && <div className="text-muted-foreground text-xs">{t("house", { no: r.house_no })}</div>}
                </TableCell>
                <TableCell className="text-sm">{r.owners ?? "—"}</TableCell>
                <TableCell className="hidden text-sm md:table-cell">
                  {r.nbhd_code ? <Mono className="text-xs">{r.nbhd_code}</Mono> : "—"}
                  <div className="text-muted-foreground text-xs">{so ? r.district_so : r.district_en}</div>
                </TableCell>
                <TableCell className="hidden text-end text-sm tabular-nums lg:table-cell">{r.area_m2 === null ? "—" : `${format.number(r.area_m2)} m²`}</TableCell>
                <TableCell className="text-sm">
                  {r.remap_status === "assigned" ? (
                    <StatusBadge tone="pending">{r.surveyor_id === me ? t("withYou") : t("with", { name: r.surveyor ?? "—" })}</StatusBadge>
                  ) : (
                    <StatusBadge tone="draft">{t("waiting")}</StatusBadge>
                  )}
                </TableCell>
                <TableCell className="text-end">
                  <Button size="sm" variant="outline" asChild>
                    <Link href={`/parcels/${r.id}`}>{t("open")}</Link>
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </>
  );
}
