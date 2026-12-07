"use client";

import { Button } from "@dhulka/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@dhulka/ui/dropdown-menu";
import { Field } from "@dhulka/ui/field";
import { NativeSelect, Tooltip } from "@dhulka/ui/form-controls";
import { LAND_USES } from "@dhulka/core/schemas";
import { Input, Textarea } from "@dhulka/ui/input";
import { BadgeCheck, Ellipsis, Info, Lock, LockOpen, MapPin, Pencil, Trash2, UserRound } from "lucide-react";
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
  // A building of flats, as in the field form: one owner (upper storeys on one bill), or an apartment split into flats
  // with an owner for each flat. It opens as it is saved: one owner, with its upper storeys.
  const [flatsValue, setFlatsValue] = useState<UnitsValue>(() => startUnits("flats"));
  useEffect(() => {
    if (dialog !== "edit") return;
    setInfo(null);
    setFlatsValue(startUnits("flats"));
    void parcelEditInfoAction({ id: parcel.id }).then((r) => {
      if (!r.ok) return;
      setInfo(r.data);
      setFlatsValue({ ...startUnits("flats"), ownership: "one", upper: r.data.upperStoreys ?? "" });
      setSizeBefore(sizeKey(r.data));
    });
  }, [dialog, parcel.id]);
  const apartment = !!info && isApartmentType(info.propertyType, info.types);
  // The building type (Valuation → Building types) of the land's price grade, grouped as in the field form.
  const buildingType = info?.buildingTypes.find((b) => b.grade_code === info.propertyType) ?? null;
  const flatsType = buildingType?.layout === "flats";
  // A storey building always has one owner; an apartment asks (when it has an owner to be the manager).
  const chooseOwnership = flatsType && info?.propertyType !== "storey" && !!info?.canSplit;
  const splitting = chooseOwnership && flatsValue.ownership === "each";
  // Upper storeys only mean something for a building of flats with one owner.
  const storeyed = !!info && flatsType && !splitting;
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
            if (info.propertyType === "storey" && info.upperStoreys !== null && !(Math.floor(Number(flatsValue.upper)) >= 1))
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
                  ...(info.upperStoreys !== null ? { upperStoreys: storeyed ? flatsValue.upper || "0" : "0" } : {}),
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
                  <Field
                    id={`type-${parcel.id}`}
                    label={tf("houseType")}
                    hint={buildingType ? tf(`layoutHint_${buildingType.layout}`) : tf("houseTypeHint")}
                    error={fe("propertyType")}
                    required
                  >
                    {/* The same choice as the field form: one house, or a building of flats (a storey building or an apartment). */}
                    <NativeSelect
                      value={buildingType ? buildingType.id : info?.propertyType ? `grade:${info.propertyType}` : ""}
                      disabled={!info}
                      onChange={(e) => {
                        if (!info || e.target.value.startsWith("grade:")) return;
                        const b = info.buildingTypes.find((x) => x.id === e.target.value);
                        setInfo({ ...info, propertyType: b?.grade_code ?? "" });
                        if (b?.layout === "flats") {
                          const ownership = b.grade_code === "storey" || !info.canSplit ? "one" : "each";
                          setFlatsValue((u) => (u.ownership === ownership ? u : { ...startUnits("flats"), ownership, upper: u.upper }));
                        }
                      }}
                    >
                      <option value="">{ta("choose")}</option>
                      {/* A type saved before that has no building type now stays as it is until another is picked. */}
                      {info?.propertyType && !buildingType && (
                        <option value={`grade:${info.propertyType}`}>
                          {(() => {
                            const g = info.types.find((x) => x.code === info.propertyType);
                            return g ? (locale === "so" ? g.name_so : g.name_en) : info.propertyType;
                          })()}
                        </option>
                      )}
                      {(["house", "flats"] as const).map((l) =>
                        info?.buildingTypes.some((x) => x.layout === l) ? (
                          <optgroup key={l} label={tf(`houseTypeGroup_${l}`)}>
                            {info.buildingTypes
                              .filter((x) => x.layout === l)
                              .map((x) => (
                                <option key={x.id} value={x.id}>
                                  {locale === "so" ? x.name_so : x.name_en}
                                </option>
                              ))}
                          </optgroup>
                        ) : null,
                      )}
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

            {/* A building of flats, as in the field form: one owner with its upper storeys on one bill, or (an apartment)
                floors and flats with an owner for each flat; the land's owner becomes the manager. */}
            {info && info.upperStoreys !== null && flatsType && (partial || info.registeredSize) && (
              <div className="space-y-2">
                {splitting && <p className="text-muted-foreground text-xs">{t("splitHint", { owner: info.currentOwner?.full_name ?? "" })}</p>}
                <FlatsInputs
                  landArea={Number(info.widthM) * Number(info.lengthM) || 0}
                  value={flatsValue}
                  onChange={setFlatsValue}
                  fixedOwner={info.currentOwner}
                  prices={{ base: priceOf("apartment"), upper: priceOf("upper"), empty: priceOf("warehouse") }}
                  buildingPrice={info.propertyType ? priceOf(info.propertyType) : null}
                  chooseOwnership={chooseOwnership}
                  storeysError={fe("upperStoreys")}
                />
                {splitting && fe("flats") && <p className="text-danger text-xs font-medium">{fe("flats")}</p>}
                {splitting && <p className="bg-muted/50 text-muted-foreground rounded-md px-3 py-2 text-xs">{t("splitBills")}</p>}
              </div>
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
