"use client";

import { Button } from "@dhulka/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@dhulka/ui/dropdown-menu";
import { Field } from "@dhulka/ui/field";
import { NativeSelect, Tooltip } from "@dhulka/ui/form-controls";
import { LAND_USES } from "@dhulka/core/schemas";
import { Input, Textarea } from "@dhulka/ui/input";
import { BadgeCheck, Building2, Ellipsis, Info, Lock, LockOpen, MapPin, Pencil, Trash2, UserRound } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { type BillCheck, deleteParcelAction, lockParcelAction, parcelBillCheckAction, parcelEditInfoAction, registerParcelAction, splitIntoFlatsAction, unlockParcelAction, updateParcelDetailsAction } from "@/app/[locale]/(staff)/parcels/actions";
import { FormDialog } from "@/components/forms/form-dialog";
import { OwnerFields } from "@/components/owners/owner-fields";
import { FlatsInputs } from "@/components/parcels/flats-inputs";
import { HouseNoSelect } from "@/components/parcels/house-no-select";
import { startUnits, type UnitsValue } from "@/components/parcels/land-units-inputs";
import { PartialRebillDialog } from "@/components/parcels/partial-rebill";
import { Link, useRouter } from "@/i18n/navigation";
import { isApartmentType } from "@/lib/apartment";

/** The size and type of land being edited, as one value to compare. */
const sizeKey = (i: { propertyType: string | null; widthM: string; lengthM: string; unit?: { ownM2: string } | null }) =>
  [i.propertyType, i.widthM, i.lengthM, i.unit?.ownM2 ?? ""].join("|");

export interface ParcelRowAbilities {
  update: boolean;
  lock: boolean;
  /** Delete this land: partial land with parcels.delete, registered land with parcels.delete_registered. */
  delete?: boolean;
  /** Move partial land with an owner to registered now (parcels.approve). */
  register?: boolean;
}

interface ParcelBits {
  id: string;
  pun: string | null;
  house_no: string | null;
  govt_receipt_no: string | null;
  plot_no?: string | null;
  locked_at: string | null;
  status?: string;
}

/** View, edit (House No, Govt. Receipt, plot), delete, and lock / unlock (partial land registers by itself once its bills are paid). Phones get one "⋯" menu in tables. */
export function ParcelRowActions({ parcel, can, onDetail = false }: { parcel: ParcelBits; can: ParcelRowAbilities; onDetail?: boolean }) {
  const t = useTranslations("parcels");
  const tc = useTranslations("common");
  const router = useRouter();
  const [dialog, setDialog] = useState<"edit" | "lock" | "unlock" | "delete" | "register" | null>(null);
  const [v, setV] = useState({ houseNo: parcel.house_no ?? "", govtReceiptNo: parcel.govt_receipt_no ?? "", plotNo: parcel.plot_no ?? "" });
  const [reason, setReason] = useState("");
  const ta = useTranslations("applications");
  const locale = useLocale();
  // The property type and unit are loaded when the edit opens (the tables don't carry them).
  type Info = Extract<Awaited<ReturnType<typeof parcelEditInfoAction>>, { ok: true }>["data"];
  const [info, setInfo] = useState<Info | null>(null);
  const ts = useTranslations("stage");
  const tf = useTranslations("parcels.fieldLand");
  const tu = useTranslations("parcels.landUnits");
  // The size and type when the edit opened: a change to them shows Re-bill and Approve after saving.
  const [sizeBefore, setSizeBefore] = useState("");
  const [bill, setBill] = useState<NonNullable<BillCheck> | null>(null);
  // An apartment saved as one house can be split into flats here, each with its own owner (as in the survey).
  const [split, setSplit] = useState(false);
  const [flatsValue, setFlatsValue] = useState<UnitsValue>(() => ({ ...startUnits("flats"), ownership: "each" }));
  useEffect(() => {
    if (dialog !== "edit") return;
    setInfo(null);
    setSplit(false);
    setFlatsValue({ ...startUnits("flats"), ownership: "each" });
    void parcelEditInfoAction({ id: parcel.id }).then((r) => {
      if (!r.ok) return;
      setInfo(r.data);
      setSizeBefore(sizeKey(r.data));
    });
  }, [dialog, parcel.id]);
  const apartment = !!info && isApartmentType(info.propertyType, info.types);
  // Upper storeys only mean something for a storey building (or a one-owner apartment).
  const splitting = apartment && !!info?.canSplit && split;
  const storeyed = !!info && !splitting && (info.propertyType === "storey" || info.propertyType === "apartment");
  const priceOf = (code: string) => info?.types.find((g) => g.code === code && g.active)?.amount ?? null;
  const locked = !!parcel.locked_at;
  const partial = parcel.status === "draft" || parcel.status === "surveyed" || parcel.status === "verified";
  const canDelete = !!can.delete && !locked;
  const canRegister = !!can.register && partial && !locked;
  const name = parcel.pun ?? t("noPun");
  const keys = onDetail ? "flex" : "hidden sm:flex";
  const close = (o: boolean) => {
    if (!o) {
      setDialog(null);
      setReason("");
    }
  };
  const key = (label: string, node: React.ReactElement) => <Tooltip content={label}>{node}</Tooltip>;

  return (
    <div className="flex items-center justify-end gap-0.5">
      {!onDetail && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" className="sm:hidden" aria-label={t("actions")}>
              <Ellipsis aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => router.push(`/parcels/${parcel.id}`)}>
              <Info aria-hidden />
              {t("actionView")}
            </DropdownMenuItem>
            {can.update && !locked && (
              <DropdownMenuItem onSelect={() => setDialog("edit")}>
                <Pencil aria-hidden />
                {tc("edit")}
              </DropdownMenuItem>
            )}
            {canRegister && (
              <DropdownMenuItem onSelect={() => setDialog("register")}>
                <BadgeCheck aria-hidden />
                {t("actionRegister")}
              </DropdownMenuItem>
            )}
            {canDelete && (
              <DropdownMenuItem onSelect={() => setDialog("delete")}>
                <Trash2 aria-hidden />
                {tc("delete")}
              </DropdownMenuItem>
            )}
            {can.lock && (
              <DropdownMenuItem onSelect={() => setDialog(locked ? "unlock" : "lock")}>
                {locked ? <LockOpen aria-hidden /> : <Lock aria-hidden />}
                {locked ? t("actionUnlock") : t("actionLock")}
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {can.update &&
        !locked &&
        key(
          tc("edit"),
          <Button variant="ghost" size="icon-sm" className={`text-success ${keys}`} aria-label={tc("edit")} onClick={() => setDialog("edit")}>
            <Pencil aria-hidden />
          </Button>,
        )}
      {!onDetail &&
        key(
          t("actionView"),
          <Button asChild variant="ghost" size="icon-sm" className={`text-status-partial ${keys}`}>
            <Link href={`/parcels/${parcel.id}`} aria-label={t("actionView")}>
              <Info aria-hidden />
            </Link>
          </Button>,
        )}
      {canRegister &&
        key(
          t("actionRegister"),
          <Button variant="ghost" size="icon-sm" className={`text-primary ${keys}`} aria-label={t("actionRegister")} onClick={() => setDialog("register")}>
            <BadgeCheck aria-hidden />
          </Button>,
        )}
      {canDelete &&
        key(
          tc("delete"),
          <Button variant="ghost" size="icon-sm" className={`text-danger ${keys}`} aria-label={tc("delete")} onClick={() => setDialog("delete")}>
            <Trash2 aria-hidden />
          </Button>,
        )}
      {can.lock &&
        key(
          locked ? t("actionUnlock") : t("actionLock"),
          <Button
            variant="ghost"
            size="icon-sm"
            className={`${locked ? "text-danger" : "text-muted-foreground"} ${keys}`}
            aria-label={locked ? t("actionUnlock") : t("actionLock")}
            onClick={() => setDialog(locked ? "unlock" : "lock")}
          >
            {locked ? <Lock aria-hidden /> : <LockOpen aria-hidden />}
          </Button>,
        )}

      <FormDialog
        open={dialog === "edit"}
        onOpenChange={close}
        title={t("editTitle", { pun: name })}
        className={splitting ? "sm:max-w-3xl" : partial || info?.ownerDetails || info?.registeredSize ? "sm:max-w-2xl" : undefined}
        description={partial ? t("editBody") : t("editBodyRegistered")}
        confirmLabel={tc("saveChanges")}
        successMessage={tc("saved")}
        onDone={() => {
          // Partial land with a new size or type: show its bill now and the new one, with Re-bill and Approve.
          if (splitting || !partial || !info || sizeKey(info) === sizeBefore) return;
          void parcelBillCheckAction({ id: parcel.id }).then((r) => r.ok && r.data && setBill(r.data));
        }}
        submit={() => {
          // Everything registering needs must be filled in (0294); the database refuses to register without it too.
          const need: Record<string, string[]> = {};
          if (!v.houseNo && !info?.unit) need.houseNo = ["validation.required"];
          if (info) {
            const sized = !info.unit && (partial || info.registeredSize);
            if (sized && !info.propertyType) need.propertyType = ["validation.required"];
            if (sized && !(Number(info.widthM) > 0)) need.widthM = ["validation.required"];
            if (sized && !(Number(info.lengthM) > 0)) need.lengthM = ["validation.required"];
            if (info.unit?.partial && !(Number(info.unit.ownM2) > 0)) need.ownM2 = ["validation.required"];
            if (info.propertyType === "storey" && info.upperStoreys !== null && !(Math.floor(Number(info.upperStoreys)) >= 1))
              need.upperStoreys = ["validation.required"];
            if (info.ownerDetails) {
              if (!info.ownerDetails.input.ownerTypeId) need["owner.ownerTypeId"] = ["validation.required"];
              if (!(info.ownerDetails.input.phone ?? "").trim()) need["owner.phone"] = ["validation.required"];
            } else if (info.owner && !info.owner.phone.trim()) need.ownerPhone = ["validation.required"];
          }
          if (splitting && flatsValue.units.length < 2) need.flats = ["validation.required"];
          if (Object.keys(need).length) return Promise.resolve({ ok: false as const, error: { code: "VALIDATION" as const, requestId: "", fieldErrors: need } });
          const saved = updateParcelDetailsAction({
            id: parcel.id,
            ...v,
            ...(info
              ? {
                  ...(partial || info.registeredSize ? { propertyType: info.propertyType } : {}),
                  ...(info.unit ? {} : { flatNo: apartment ? info.flatNo : "" }),
                  landUse: info.landUse,
                  // Another type has no upper storeys: they go back to 0 so they are no longer billed.
                  ...(info.upperStoreys !== null ? { upperStoreys: storeyed ? info.upperStoreys : "0" } : {}),
                  ...(info.unit
                    ? info.unit.partial
                      ? { ownM2: info.unit.ownM2, ...(info.unit.flats ? { unitFloor: info.unit.floor } : {}) }
                      : {}
                    : partial || info.registeredSize
                      ? { widthM: info.widthM, lengthM: info.lengthM }
                      : {}),
                  // With full owner details, the name and phone come from them (saved together with the land).
                  ...(info.ownerDetails
                    ? {
                        ownerName: info.ownerDetails.input.fullName ?? "",
                        ownerPhone: info.ownerDetails.input.phone ?? "",
                        ownerId: info.ownerDetails.id,
                        owner: info.ownerDetails.input,
                      }
                    : info.owner
                      ? { ownerName: info.owner.name, ownerPhone: info.owner.phone }
                      : {}),
                }
              : {}),
          });
          if (!splitting) return saved;
          // The land's details first (its size), then the flats: the floors above the ground floor and each flat.
          return saved.then((res) =>
            !res.ok
              ? res
              : splitIntoFlatsAction({
                  id: parcel.id,
                  floors: Math.max(Math.floor(Number(flatsValue.levels)) - 1, 1),
                  units: flatsValue.units.map((u) => ({ no: u.no, floor: Number(u.floor), ownM2: Number(u.own), ownerName: u.ownerName, ownerPhone: u.ownerPhone })),
                }),
          );
        }}
      >
        {(fe) => (
          <div className="space-y-4">
            {/* The land: where it is, what it is and how big. */}
            <fieldset className="space-y-3 rounded-md border p-3">
              <legend className="flex items-center gap-1.5 px-1 text-sm font-medium">
                <MapPin className="size-4" aria-hidden />
                {t("editLand")}
              </legend>
              <div className="grid items-start gap-3 sm:grid-cols-2">
                <Field id={`house-${parcel.id}`} label={t("houseNo")} error={fe("houseNo")} required={!info?.unit}>
                  <HouseNoSelect source={{ parcelId: parcel.id }} value={v.houseNo} onChange={(houseNo) => setV({ ...v, houseNo })} />
                </Field>
                <Field id={`plot-${parcel.id}`} label={t("plotNo")} error={fe("plotNo")}>
                  <Input value={v.plotNo} maxLength={40} onChange={(e) => setV({ ...v, plotNo: e.target.value })} />
                </Field>
                {/* Registered land keeps the size and type its bills and certificate were made from. */}
                {(partial || info?.registeredSize) && (
                  <Field id={`type-${parcel.id}`} label={ta("propertyType")} error={fe("propertyType")} required>
                    <NativeSelect value={info?.propertyType ?? ""} disabled={!info} onChange={(e) => info && setInfo({ ...info, propertyType: e.target.value })}>
                      <option value="">{ta("choose")}</option>
                      {(info?.types ?? [])
                        .filter((p) => p.active || p.code === info?.propertyType)
                        .map((p) => (
                          <option key={p.code} value={p.code}>
                            {locale === "so" ? p.name_so : p.name_en}
                          </option>
                        ))}
                    </NativeSelect>
                  </Field>
                )}
                <Field id={`use-${parcel.id}`} label={ts("landUse")}>
                  <NativeSelect value={info?.landUse ?? "residential"} disabled={!info} onChange={(e) => info && setInfo({ ...info, landUse: e.target.value as Info["landUse"] })}>
                    {LAND_USES.map((u) => (
                      <option key={u} value={u}>
                        {ts(`landUses.${u}`)}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
                {/* Storeys above the ground floor: billed on the same invoice at the Upper Floors price. */}
                {info && info.upperStoreys !== null && storeyed && (
                  <Field id={`storeys-${parcel.id}`} label={tf("upperStoreys")} hint={tf("upperStoreysEditHint")} error={fe("upperStoreys")} required={info.propertyType === "storey"}>
                    <Input type="number" inputMode="numeric" min={0} max={100} value={info.upperStoreys} onChange={(e) => setInfo({ ...info, upperStoreys: e.target.value })} />
                  </Field>
                )}
                {apartment && !info?.unit && !splitting && (
                  <Field id={`flat-${parcel.id}`} label={ta("flatNo")} hint={ta("flatNoHint")} error={fe("flatNo")} className="sm:col-span-2">
                    <Input value={info!.flatNo} maxLength={20} onChange={(e) => setInfo({ ...info!, flatNo: e.target.value })} />
                  </Field>
                )}
                {info?.unit
                  ? info.unit.partial && (
                      <>
                        <Field id={`own-${parcel.id}`} label={tu("ownM2")} hint={t("rebillHint")} error={fe("ownM2")} required>
                          <Input type="number" inputMode="decimal" min={0} step="0.01" value={info.unit.ownM2} onChange={(e) => setInfo({ ...info, unit: { ...info.unit!, ownM2: e.target.value } })} />
                        </Field>
                        {info.unit.flats && (
                          <Field id={`floor-${parcel.id}`} label={tu("floor")} error={fe("unitFloor")}>
                            <Input type="number" inputMode="numeric" min={0} max={info.unit.floors ?? undefined} value={info.unit.floor} onChange={(e) => setInfo({ ...info, unit: { ...info.unit!, floor: e.target.value } })} />
                          </Field>
                        )}
                      </>
                    )
                  : (partial || info?.registeredSize) && (
                      <>
                        <Field id={`w-${parcel.id}`} label={ta("plotWidth")} error={fe("widthM")} required>
                          <Input type="number" inputMode="decimal" min={0} step="0.1" value={info?.widthM ?? ""} disabled={!info} onChange={(e) => info && setInfo({ ...info, widthM: e.target.value })} />
                        </Field>
                        <Field id={`l-${parcel.id}`} label={ta("plotLength")} error={fe("lengthM")} required>
                          <Input type="number" inputMode="decimal" min={0} step="0.1" value={info?.lengthM ?? ""} disabled={!info} onChange={(e) => info && setInfo({ ...info, lengthM: e.target.value })} />
                        </Field>
                        {/* The size worked out as it is typed: the bill is made from it. */}
                        {info && Number(info.widthM) > 0 && Number(info.lengthM) > 0 && (
                          <p className="bg-muted/50 rounded-md px-3 py-2 text-sm sm:col-span-2">
                            <span className="text-muted-foreground">{tf("area")}: </span>
                            <span className="font-medium tabular-nums">{Math.round(Number(info.widthM) * Number(info.lengthM) * 10) / 10} m²</span>
                            <span className="text-muted-foreground ms-2 text-xs">{t(partial ? "rebillHint" : "rebillHintRegistered")}</span>
                          </p>
                        )}
                      </>
                    )}
              </div>
            </fieldset>

            {/* An apartment saved as one house: its floors and flats, each flat with its own owner (as in the survey). */}
            {apartment && info?.canSplit && (
              <fieldset className="space-y-3 rounded-md border p-3">
                <legend className="flex items-center gap-1.5 px-1 text-sm font-medium">
                  <Building2 className="size-4" aria-hidden />
                  {t("splitTitle")}
                </legend>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={split} onChange={(e) => setSplit(e.target.checked)} />
                  {t("splitToggle")}
                </label>
                {split && (
                  <>
                    <p className="text-muted-foreground text-xs">{t("splitHint", { owner: info.currentOwner?.full_name ?? "" })}</p>
                    <FlatsInputs
                      landArea={Number(info.widthM) * Number(info.lengthM) || 0}
                      value={flatsValue}
                      onChange={(next) => setFlatsValue({ ...next, ownership: "each" })}
                      fixedOwner={info.currentOwner}
                      prices={{ base: priceOf("apartment"), upper: priceOf("upper"), empty: priceOf("warehouse") }}
                    />
                    {fe("flats") && <p className="text-danger text-xs font-medium">{fe("flats")}</p>}
                    <p className="bg-muted/50 text-muted-foreground rounded-md px-3 py-2 text-xs">{t("splitBills")}</p>
                  </>
                )}
              </fieldset>
            )}

            {/* The owner, saved in the same go. */}
            {info?.ownerDetails ? (
              <OwnerFields value={info.ownerDetails.input} onChange={(input) => setInfo({ ...info, ownerDetails: { ...info.ownerDetails!, input } })} error={fe} />
            ) : (
              info?.owner && (
                <fieldset className="space-y-3 rounded-md border p-3">
                  <legend className="flex items-center gap-1.5 px-1 text-sm font-medium">
                    <UserRound className="size-4" aria-hidden />
                    {tf("ownerName")}
                  </legend>
                  <div className="grid items-start gap-3 sm:grid-cols-2">
                    <Field id={`owner-${parcel.id}`} label={tf("ownerName")} error={fe("ownerName")}>
                      <Input allow="letters" value={info.owner.name} maxLength={120} onChange={(e) => setInfo({ ...info, owner: { ...info.owner!, name: e.target.value } })} />
                    </Field>
                    <Field id={`phone-${parcel.id}`} label={tf("ownerPhone")} error={fe("ownerPhone")} required>
                      <Input type="tel" value={info.owner.phone} maxLength={30} onChange={(e) => setInfo({ ...info, owner: { ...info.owner!, phone: e.target.value } })} />
                    </Field>
                  </div>
                </fieldset>
              )
            )}
          </div>
        )}
      </FormDialog>
      {bill && (
        <PartialRebillDialog
          open
          onOpenChange={(o) => !o && setBill(null)}
          parcelId={parcel.id}
          check={bill}
          can={{ rebill: can.update }}
        />
      )}
      <FormDialog
        open={dialog === "register"}
        onOpenChange={close}
        title={t("registerTitle", { pun: name })}
        description={t("registerBody")}
        confirmLabel={t("actionRegister")}
        successMessage={t("registeredDone")}
        submit={() => registerParcelAction({ parcelId: parcel.id })}
        onDone={() => router.refresh()}
      />
      <FormDialog
        open={dialog === "delete"}
        onOpenChange={close}
        title={t("deleteTitle", { pun: name })}
        description={partial ? t("deleteBodyPartial") : t("deleteBodyRegistered")}
        confirmLabel={tc("delete")}
        destructive
        successMessage={t("deleted")}
        submit={() => deleteParcelAction({ id: parcel.id, reason })}
        onDone={() => onDetail && router.push("/parcels")}
      >
        {(fe) => (
          <Field id={`delete-${parcel.id}`} label={t("deleteReason")} error={fe("reason")} required>
            <Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
        )}
      </FormDialog>
      <FormDialog
        open={dialog === "lock" || dialog === "unlock"}
        onOpenChange={close}
        title={dialog === "unlock" ? t("unlockTitle", { pun: name }) : t("lockTitle", { pun: name })}
        description={dialog === "unlock" ? t("unlockBody") : t("lockBody")}
        confirmLabel={dialog === "unlock" ? t("actionUnlock") : t("actionLock")}
        destructive={dialog === "lock"}
        successMessage={dialog === "unlock" ? t("unlocked") : t("locked")}
        submit={() => (dialog === "unlock" ? unlockParcelAction({ id: parcel.id, reason }) : lockParcelAction({ id: parcel.id, reason }))}
      >
        {(fe) => (
          <Field id={`reason-${parcel.id}`} label={t("lockReason")} hint={t("lockReasonHint")} error={fe("reason")} required>
            <Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
        )}
      </FormDialog>
    </div>
  );
}
