"use client";

import { Button } from "@dhulka/ui/button";
import { EmptyState, Mono } from "@dhulka/ui/misc";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@dhulka/ui/table";
import { Route } from "lucide-react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { ZoneRowActions } from "@/components/parcels/zone-row-actions";
import { Link } from "@/i18n/navigation";
import type { ZoneRow } from "@/lib/server/zones";

/**
 * Assigned zones with their progress (houses recorded since assignment out of the target). Work happens on the zone's
 * page: its name, or Open. Whoever gives out zones (`manage`) gets Change surveyor and Cancel instead of Open.
 */
export function ZoneTable({ rows, me, manage }: { rows: ZoneRow[]; me: string; manage?: { change: boolean; cancel: boolean } }) {
  const t = useTranslations("yetToRegister.zones");
  const locale = useLocale();
  const format = useFormatter();
  const name = (o: { name_so: string; name_en: string }) => (locale === "so" ? o.name_so : o.name_en);
  if (rows.length === 0) return <EmptyState icon={<Route />} title={t("empty")} description={t("emptyBody")} />;
  return (
    <>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("neighbourhood")}</TableHead>
            <TableHead className="hidden md:table-cell">{t("surveyor")}</TableHead>
            <TableHead>{t("progress")}</TableHead>
            <TableHead className="hidden text-end lg:table-cell">{t("partial")}</TableHead>
            <TableHead className="hidden text-end lg:table-cell">{t("registered")}</TableHead>
            <TableHead className="hidden xl:table-cell">{t("assigned")}</TableHead>
            <TableHead className="text-end">{t("actions")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((z) => {
            const pct = Math.min(100, Math.floor((z.recorded / z.target) * 100));
            const mine = z.surveyor_id === me;
            return (
              <TableRow key={z.id}>
                <TableCell className="text-sm">
                  <Link href={`/surveys/zones/${z.id}`} className="hover:text-primary font-medium underline-offset-2 hover:underline">
                    {name(z)}
                  </Link>
                  <Mono className="text-muted-foreground ms-2 text-xs">{z.code}</Mono>
                  <div className="text-muted-foreground text-xs">{locale === "so" ? z.district_so : z.district_en}</div>
                  {z.note && <div className="text-muted-foreground text-xs italic">{z.note}</div>}
                </TableCell>
                <TableCell className="hidden text-sm md:table-cell">{mine ? t("you") : (z.surveyor ?? "—")}</TableCell>
                <TableCell className="min-w-36 text-sm">
                  <div className="tabular-nums">{t("count", { recorded: format.number(z.recorded), target: format.number(z.target) })}</div>
                  <div className="bg-muted mt-1 h-1.5 w-full overflow-hidden rounded-full" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                    <div className={`h-full ${pct >= 100 ? "bg-status-approved" : "bg-primary"}`} style={{ width: `${pct}%` }} />
                  </div>
                  {(z.status !== "open" || pct >= 100) && <div className="text-muted-foreground mt-0.5 text-xs">{t(`status.${z.status === "open" ? "done" : z.status}`)}</div>}
                </TableCell>
                <TableCell className="hidden text-end text-sm tabular-nums lg:table-cell">{format.number(z.partial)}</TableCell>
                <TableCell className="hidden text-end text-sm tabular-nums lg:table-cell">{format.number(z.registered)}</TableCell>
                <TableCell className="text-muted-foreground hidden text-xs xl:table-cell">
                  {format.dateTime(new Date(z.assigned_at), { dateStyle: "medium" })}
                  {z.assigned_by && <div>{z.assigned_by}</div>}
                </TableCell>
                <TableCell className="text-end">
                  {manage?.change || manage?.cancel ? (
                    z.status === "open" && <ZoneRowActions zone={z} name={name(z)} canChange={manage.change} canCancel={manage.cancel} />
                  ) : (
                    <Button size="sm" variant="outline" asChild>
                      <Link href={`/surveys/zones/${z.id}`}>{t("open")}</Link>
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </>
  );
}
