"use client";

import { Button } from "@dhulka/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@dhulka/ui/dropdown-menu";
import { Tooltip } from "@dhulka/ui/form-controls";
import { Ellipsis, Info, Pencil } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { EditOwner } from "@/app/[locale]/(staff)/owners/[id]/edit-owner";
import { Link, useRouter } from "@/i18n/navigation";
import type { PartyRow } from "@/lib/server/applications";

type Districts = { id: string; name_so: string; name_en: string }[];

/** Row keys for a building manager: view their record and edit their details. */
export function ManagerRowActions({
  partyId,
  party,
  districts,
  can,
}: {
  partyId: string | null;
  /** The manager's full record, for Edit (null for a name typed before managers were people). */
  party: PartyRow | null;
  districts: Districts;
  can: { edit: boolean };
}) {
  const t = useTranslations("managers");
  const tc = useTranslations("common");
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const icon = (label: string, node: React.ReactElement) => <Tooltip content={label}>{node}</Tooltip>;
  const canEdit = can.edit && !!party;

  return (
    <div className="flex items-center justify-end gap-0.5">
      {/* Phones: one "⋯" menu. */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" className="sm:hidden" aria-label={t("actions")}>
            <Ellipsis aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {partyId && (
            <DropdownMenuItem onSelect={() => router.push(`/owners/${partyId}`)}>
              <Info aria-hidden />
              {t("actionView")}
            </DropdownMenuItem>
          )}
          {canEdit && (
            <DropdownMenuItem onSelect={() => setEditing(true)}>
              <Pencil aria-hidden />
              {tc("edit")}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      {partyId &&
        icon(
          t("actionView"),
          <Button asChild variant="ghost" size="icon-sm" className="text-status-partial hidden sm:flex">
            <Link href={`/owners/${partyId}`} aria-label={t("actionView")}>
              <Info aria-hidden />
            </Link>
          </Button>,
        )}
      {canEdit &&
        icon(
          tc("edit"),
          <Button variant="ghost" size="icon-sm" className="hidden sm:flex" aria-label={tc("edit")} onClick={() => setEditing(true)}>
            <Pencil aria-hidden />
          </Button>,
        )}

      {canEdit && <EditOwner party={party!} districts={districts} hideTrigger open={editing} onOpenChange={setEditing} />}
    </div>
  );
}
