"use client";

import { Button } from "@dhulka/ui/button";
import { Field } from "@dhulka/ui/field";
import { NativeSelect } from "@dhulka/ui/form-controls";
import { UserRoundPen, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { closeZoneAction, districtSurveyorsAction, reassignZoneAction } from "@/app/[locale]/(staff)/parcels/yet-to-register/actions";
import { FormDialog } from "@/components/forms/form-dialog";
import type { ZoneRow } from "@/lib/server/zones";

type Surveyor = { user_id: string; full_name: string; open_zones: number; open_tasks: number };

/** On an open zone's row, for whoever gives out zones: hand it to another surveyor, or call it off. */
export function ZoneRowActions({ zone, name, canChange, canCancel }: { zone: ZoneRow; name: string; canChange: boolean; canCancel: boolean }) {
  const t = useTranslations("yetToRegister.zones");
  const ta = useTranslations("yetToRegister.assign");
  const [open, setOpen] = useState<"change" | "cancel" | null>(null);
  const [surveyors, setSurveyors] = useState<Surveyor[] | null>(null);
  const [surveyor, setSurveyor] = useState("");

  const change = () => {
    setSurveyor("");
    setSurveyors(null);
    setOpen("change");
    void districtSurveyorsAction({ districtId: zone.district_id }).then((r) => setSurveyors(r.ok ? r.data.filter((s) => s.user_id !== zone.surveyor_id) : []));
  };
  const close = (o: boolean) => !o && setOpen(null);

  return (
    <div className="flex justify-end gap-2">
      {canChange && (
        <Button size="icon" variant="outline" aria-label={t("change")} title={t("change")} onClick={change}>
          <UserRoundPen aria-hidden />
        </Button>
      )}
      {canCancel && (
        <Button size="icon" variant="outline" className="text-danger" aria-label={t("cancel")} title={t("cancel")} onClick={() => setOpen("cancel")}>
          <X aria-hidden />
        </Button>
      )}
      <FormDialog
        open={open === "change"}
        onOpenChange={close}
        title={t("changeTitle", { name })}
        description={t("changeBody", { surveyor: zone.surveyor ?? "—" })}
        confirmLabel={t("change")}
        successMessage={t("changed")}
        submit={() => reassignZoneAction({ id: zone.id, surveyorId: surveyor })}
      >
        {(fe) => (
          <Field id={`surveyor-${zone.id}`} label={t("surveyor")} error={fe("surveyorId")} hint={surveyors?.length === 0 ? t("noOther") : undefined} required>
            <NativeSelect value={surveyor} disabled={!surveyors?.length} onChange={(e) => setSurveyor(e.target.value)}>
              <option value="">{ta("choose")}</option>
              {(surveyors ?? []).map((s) => (
                <option key={s.user_id} value={s.user_id}>
                  {s.full_name} · {ta("load", { zones: s.open_zones, tasks: s.open_tasks })}
                </option>
              ))}
            </NativeSelect>
          </Field>
        )}
      </FormDialog>
      <FormDialog
        open={open === "cancel"}
        onOpenChange={close}
        title={t("cancelTitle", { name })}
        description={t("cancelBody")}
        confirmLabel={t("cancel")}
        destructive
        successMessage={t("closed")}
        submit={() => closeZoneAction({ id: zone.id, status: "cancelled" })}
      />
    </div>
  );
}
