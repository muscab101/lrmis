"use client";

import type { AppError } from "@dhulka/core/errors";
import { Button } from "@dhulka/ui/button";
import { Field } from "@dhulka/ui/field";
import { NativeSelect } from "@dhulka/ui/form-controls";
import { Input } from "@dhulka/ui/input";
import { toast } from "@dhulka/ui/toaster";
import { MapPinned, UserCheck } from "lucide-react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";
import { areaRemapSummaryAction, assignAreaRemapAction, assignZoneAction, districtSurveyorsAction } from "@/app/[locale]/(staff)/parcels/yet-to-register/actions";
import { FormError } from "@/components/forms/form-error";
import { usePathname, useRouter } from "@/i18n/navigation";
import { useSearchParams } from "next/navigation";
import { useValidationMessage } from "@/lib/client/errors";
import type { ZonePlace } from "@/lib/server/zones";

type Named = { id: string; name_so: string; name_en: string };

interface Props {
  districts: Named[];
  sections: ZonePlace[];
  sectors: ZonePlace[];
  neighbourhoods: (ZonePlace & { capacity: number | null })[];
  /** Per neighbourhood: land waiting and registered, and whether a zone is already open there. */
  status: Record<string, { partial: number; registered: number; openZone: string | null }>;
  /** Start with this neighbourhood chosen (Assign zone on a row below). */
  initialNeighbourhood?: string | null;
  /** Start on this job: a survey zone (register new land) or remapping the land already in the system. */
  initialJob?: "zone" | "remap";
  /** Remapping: start with this area chosen (the list below follows it). */
  initialArea?: { level: RemapLevel; id: string } | null;
}

export type RemapLevel = "district" | "section" | "sector" | "neighbourhood";

/**
 * District → section → sector → neighbourhood, then its capacity, then the surveyor who takes it. Or, for Remapping,
 * the land already in the system of the area chosen (a whole district, section or sector, or one neighbourhood) goes
 * to one surveyor to put where it really is on the map.
 */
export function ZoneAssigner({ districts, sections, sectors, neighbourhoods, status, initialNeighbourhood = null, initialJob = "zone", initialArea = null }: Props) {
  const t = useTranslations("yetToRegister.assign");
  const [job, setJob] = useState<"zone" | "remap">(initialJob);
  const [remap, setRemap] = useState<{ total: number; guessed: number; assigned: number } | null>(null);
  // Follow the page's address (a link back to the zones, the browser's back button).
  useEffect(() => setJob(initialJob), [initialJob]);
  const locale = useLocale();
  const format = useFormatter();
  const vm = useValidationMessage();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const name = (o: { name_so: string; name_en: string }) => (locale === "so" ? o.name_so : o.name_en);
  // A neighbourhood picked from a row (or the remapping area in the address) fills in the places above it.
  const startId = initialNeighbourhood ?? initialArea?.id ?? null;
  const startLevel: RemapLevel = initialNeighbourhood ? "neighbourhood" : (initialArea?.level ?? "neighbourhood");
  const start = startLevel === "neighbourhood" ? neighbourhoods.find((n) => n.id === startId) : undefined;
  const startSector = start ? sectors.find((k) => k.id === start.parent) : startLevel === "sector" ? sectors.find((k) => k.id === startId) : undefined;
  const startSection = startSector ? sections.find((s) => s.id === startSector.parent) : startLevel === "section" ? sections.find((s) => s.id === startId) : undefined;
  const startDistrict = startSection?.parent ?? (startLevel === "district" && districts.some((d) => d.id === startId) ? startId! : undefined);
  const [district, setDistrict] = useState(startDistrict ?? (districts.length === 1 ? districts[0]!.id : ""));
  const [section, setSection] = useState(startSection?.id ?? "");
  const [sector, setSector] = useState(startSector?.id ?? "");
  const [nbhd, setNbhd] = useState(start?.id ?? "");
  const [surveyor, setSurveyor] = useState("");
  const [note, setNote] = useState("");
  const [surveyors, setSurveyors] = useState<{ user_id: string; full_name: string; open_zones: number; open_tasks: number }[]>([]);
  const [error, setError] = useState<AppError | null>(null);
  const [saving, setSaving] = useState(false);
  const fe = (k: string) => vm(error?.fieldErrors?.[k]?.[0]);

  const sectionList = useMemo(() => sections.filter((s) => s.parent === district), [sections, district]);
  const sectorList = useMemo(() => sectors.filter((s) => s.parent === section), [sectors, section]);
  const nbhdList = useMemo(() => neighbourhoods.filter((n) => n.parent === sector), [neighbourhoods, sector]);
  const chosen = neighbourhoods.find((n) => n.id === nbhd) ?? null;
  const info = nbhd ? status[nbhd] : undefined;

  useEffect(() => {
    setSurveyors([]);
    setSurveyor("");
    if (!district) return;
    void districtSurveyorsAction({ districtId: district }).then((r) => r.ok && setSurveyors(r.data));
  }, [district]);

  // Remapping works on the deepest place chosen: a whole district, section or sector, or one neighbourhood.
  const area: { level: RemapLevel; id: string } | null = nbhd
    ? { level: "neighbourhood", id: nbhd }
    : sector
      ? { level: "sector", id: sector }
      : section
        ? { level: "section", id: section }
        : district
          ? { level: "district", id: district }
          : null;
  const areaName =
    area?.level === "neighbourhood"
      ? chosen && (chosen.code === name(chosen) ? chosen.code : `${chosen.code} · ${name(chosen)}`)
      : area?.level === "sector"
        ? name(sectors.find((k) => k.id === sector) ?? { name_so: "", name_en: "" })
        : area?.level === "section"
          ? name(sections.find((k) => k.id === section) ?? { name_so: "", name_en: "" })
          : area
            ? name(districts.find((d) => d.id === district) ?? { name_so: "", name_en: "" })
            : "";
  // Survey zone: the houses already registered, and those still waiting, in the whole area chosen.
  const areaLevel = area?.level;
  const areaId = area?.id;
  const land = useMemo(() => {
    const sum = { registered: 0, partial: 0 };
    if (!areaLevel) return sum;
    const inSections = new Set(areaLevel === "district" ? sections.filter((s) => s.parent === areaId).map((s) => s.id) : [areaId]);
    const inSectors = new Set(areaLevel === "sector" ? [areaId] : sectors.filter((s) => inSections.has(s.parent)).map((s) => s.id));
    for (const n of neighbourhoods) {
      if (areaLevel === "neighbourhood" ? n.id !== areaId : !inSectors.has(n.parent)) continue;
      sum.registered += status[n.id]?.registered ?? 0;
      sum.partial += status[n.id]?.partial ?? 0;
    }
    return sum;
  }, [areaLevel, areaId, sections, sectors, neighbourhoods, status]);
  const [refreshed, setRefreshed] = useState(0);

  // Remapping: what the area has to remap.
  useEffect(() => {
    setRemap(null);
    if (job !== "remap" || !area) return;
    let live = true;
    void areaRemapSummaryAction(area).then((r) => {
      if (!live || !r.ok) return;
      setRemap(r.data);
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the area is its level and id
  }, [job, area?.level, area?.id, refreshed]);
  // Only the houses with no map yet are given out.
  const remapCount = remap?.guessed ?? 0;

  // The list of land without a map below follows the area chosen here.
  useEffect(() => {
    if (job !== "remap") return;
    const q = new URLSearchParams(searchParams.toString());
    if ((q.get("level") ?? "") === (area?.level ?? "") && (q.get("area") ?? "") === (area?.id ?? "")) return;
    if (area) {
      q.set("level", area.level);
      q.set("area", area.id);
    } else {
      q.delete("level");
      q.delete("area");
    }
    q.delete("upage");
    router.replace(`${pathname}?${q}`, { scroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the area changes (the job switch sets it itself)
  }, [area?.level, area?.id]);

  const assignRemap = async () => {
    if (!area) return;
    setSaving(true);
    setError(null);
    const res = await assignAreaRemapAction({ ...area, surveyorId: surveyor, note, onlyGuessed: true });
    setSaving(false);
    if (!res.ok) return setError(res.error);
    toast.success(t("remapAssigned", { count: res.data.count }));
    setNote("");
    setRefreshed((n) => n + 1);
    router.refresh();
  };

  const assign = async () => {
    setSaving(true);
    setError(null);
    // The zone's size is the neighbourhood's capacity.
    const res = await assignZoneAction({ neighbourhoodId: nbhd, surveyorId: surveyor, note });
    setSaving(false);
    if (!res.ok) return setError(res.error);
    toast.success(t("assigned"));
    setNbhd("");
    setNote("");
    router.refresh();
  };

  return (
    <div className="space-y-4">
      <div role="radiogroup" aria-label={t("job")} className="bg-muted inline-flex rounded-md p-0.5 text-sm">
        {(["zone", "remap"] as const).map((j) => (
          <button
            key={j}
            type="button"
            role="radio"
            aria-checked={job === j}
            onClick={() => {
              setJob(j);
              setError(null);
              // The table below follows the choice: survey zones (new land), or the remapping given out and how it goes.
              const q = new URLSearchParams(searchParams.toString());
              q.set("tab", "zones");
              q.delete("page");
              if (j === "remap") {
                q.set("job", "remap");
                if (area) {
                  q.set("level", area.level);
                  q.set("area", area.id);
                }
              } else {
                q.delete("job");
                q.delete("level");
                q.delete("area");
                q.delete("upage");
                q.delete("list");
              }
              router.replace(`${pathname}?${q}`, { scroll: false });
            }}
            className={`rounded px-3 py-1.5 font-medium transition-colors ${job === j ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
          >
            {t(j === "zone" ? "jobZone" : "jobRemap")}
          </button>
        ))}
      </div>
      {job === "remap" && <p className="text-muted-foreground text-sm">{t("remapHelp")}</p>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field id="zoneDistrict" label={t("district")} required>
          <NativeSelect
            value={district}
            onChange={(e) => {
              setDistrict(e.target.value);
              setSection("");
              setSector("");
              setNbhd("");
            }}
          >
            <option value="">{t("choose")}</option>
            {districts.map((d) => (
              <option key={d.id} value={d.id}>
                {name(d)}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="zoneSection" label={t("section")} required={job === "zone"}>
          <NativeSelect
            value={section}
            disabled={!district}
            onChange={(e) => {
              setSection(e.target.value);
              setSector("");
              setNbhd("");
            }}
          >
            <option value="">{!sectionList.length ? t("none") : job === "remap" ? t("whole") : t("choose")}</option>
            {sectionList.map((s) => (
              <option key={s.id} value={s.id}>
                {s.code} · {name(s)}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="zoneSector" label={t("sector")} required={job === "zone"}>
          <NativeSelect
            value={sector}
            disabled={!section}
            onChange={(e) => {
              setSector(e.target.value);
              setNbhd("");
            }}
          >
            <option value="">{!sectorList.length ? t("none") : job === "remap" ? t("whole") : t("choose")}</option>
            {sectorList.map((s) => (
              <option key={s.id} value={s.id}>
                {name(s)}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="neighbourhoodId" label={t("neighbourhood")} error={fe("neighbourhoodId")} required={job === "zone"}>
          <NativeSelect value={nbhd} disabled={!sector} onChange={(e) => setNbhd(e.target.value)}>
            <option value="">{!nbhdList.length ? t("none") : job === "remap" ? t("whole") : t("choose")}</option>
            {nbhdList.map((n) => (
              <option key={n.id} value={n.id}>
                {/* Banaadir blocks are named by their code (BDSYKW01): say it once. */}
                {n.code === name(n) ? n.code : `${n.code} · ${name(n)}`}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>

      {area && job === "remap" && (
        <div className="space-y-3 rounded-md border bg-muted/30 p-3 text-sm">
          <div className="font-medium">{t(`remapArea_${area.level}`, { name: areaName ?? "" })}</div>
          <div>
            <div className="label-caps text-muted-foreground">{t("remapNeed")}</div>
            <div className="text-lg font-semibold tabular-nums">{remap ? format.number(remap.guessed) : "…"}</div>
          </div>
          {remap && remap.guessed === 0 && <p className="text-muted-foreground">{t("remapNothing")}</p>}
        </div>
      )}

      {area && job === "zone" && (
        <div className="space-y-3 rounded-md border bg-muted/30 p-3 text-sm">
          <div className="font-medium">{t(`remapArea_${area.level}`, { name: areaName ?? "" })}</div>
          <div className="grid gap-3 sm:grid-cols-4">
            <div>
              <div className="label-caps text-muted-foreground">{t("housesRegistered")}</div>
              <div className="text-lg font-semibold tabular-nums">{format.number(land.registered)}</div>
            </div>
            <div>
              <div className="label-caps text-muted-foreground">{t("housesWaiting")}</div>
              <div className="text-lg font-semibold tabular-nums">{format.number(land.partial)}</div>
            </div>
            {chosen && (
              <>
                <div>
                  <div className="label-caps text-muted-foreground">{t("capacity")}</div>
                  <div className="text-lg font-semibold tabular-nums">{chosen.capacity ? format.number(chosen.capacity) : "—"}</div>
                  {!chosen.capacity && <div className="text-status-rejected text-xs">{t("noCapacity")}</div>}
                </div>
                <div>
                  <div className="label-caps text-muted-foreground">{t("zone")}</div>
                  <div className={info?.openZone ? "text-status-pending" : "text-muted-foreground"}>{info?.openZone ? t("openZone", { name: info.openZone }) : t("noZone")}</div>
                </div>
              </>
            )}
          </div>
          {land.registered === 0 && <p className="text-muted-foreground">{t("noneRegistered")}</p>}
          {!chosen && <p className="text-muted-foreground">{t("pickNeighbourhood")}</p>}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="surveyorId" label={t("surveyor")} error={fe("surveyorId")} hint={district && surveyors.length === 0 ? t("noSurveyors") : undefined} required>
          <NativeSelect value={surveyor} disabled={!district || surveyors.length === 0} onChange={(e) => setSurveyor(e.target.value)}>
            <option value="">{t("choose")}</option>
            {surveyors.map((s) => (
              <option key={s.user_id} value={s.user_id}>
                {s.full_name} — {t("load", { zones: s.open_zones, tasks: s.open_tasks })}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="note" label={t("note")} error={fe("note")}>
          <Input value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>

      {fe("target") && <p className="text-status-rejected text-sm">{fe("target")}</p>}
      <FormError error={error} />
      <div className="flex justify-end">
        {job === "remap" ? (
          <Button onClick={() => void assignRemap()} loading={saving} disabled={!area || !surveyor || remapCount === 0}>
            <MapPinned aria-hidden />
            {t("remapSubmit", { count: remapCount })}
          </Button>
        ) : (
          <Button onClick={() => void assign()} loading={saving} disabled={!nbhd || !surveyor || !chosen?.capacity || Boolean(info?.openZone)}>
            <UserCheck aria-hidden />
            {t("submit")}
          </Button>
        )}
      </div>
    </div>
  );
}
