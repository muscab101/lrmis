"use client";

import { Button } from "@dhulka/ui/button";
import { AsyncCombobox, type ComboOption } from "@dhulka/ui/combobox";
import { Checkbox, NativeSelect } from "@dhulka/ui/form-controls";
import { cn } from "@dhulka/ui/lib/cn";
import { Mono } from "@dhulka/ui/misc";
import type { FilterSpecification, MapGeoJSONFeature } from "maplibre-gl";
import { Layers, MapPin, MapPinned, PencilRuler, X } from "lucide-react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { DhulkaMap, type DhulkaMapHandle, type MapView } from "@/components/map/dhulka-map";
import { DEMOLISHED_COLOUR, districtColourFor, LAYER_MINZOOM, LEGEND, PIN_COLOURS, PIN_OWING, PIN_PAID, type BaseMap, type BoundaryLayer } from "@/components/map/style";
import { Link } from "@/i18n/navigation";
import { getGeometryAction, neighbourhoodLandBboxAction, searchNeighbourhoodsAction } from "../locations/actions";
import { parcelSummaryAction } from "../parcels/actions";
import { fullHouseNo } from "@/lib/house-no";
import { HouseCallout } from "./house-callout";
import { type EditTarget, formatArea, formatLength, MapTools, measureShape } from "./map-tools";
import { whenMapReady } from "@/components/map/when-ready";

// v2: new defaults (satellite, districts and parcels only) apply once to everyone, then each choice is remembered.
const PREFS_KEY = "dhulka.map.prefs.v2";

interface Prefs {
  base: BaseMap;
  visible: Record<BoundaryLayer, boolean>;
}

const DEFAULT_PREFS: Prefs = {
  base: "satellite",
  visible: { districts: true, sections: false, sectors: false, neighbourhoods: false, streets: false, facilities: false },
};

export function MapWorkspace({
  initialView,
  extent,
  canEditLocations,
  canViewParcels,
  canMarkDemolished,
  districts,
}: {
  initialView: MapView | undefined;
  extent: [number, number, number, number] | null;
  canEditLocations: boolean;
  canViewParcels: boolean;
  canMarkDemolished: boolean;
  districts: { id: string; code: string; name_so: string; name_en: string; has_geom: boolean | null }[];
}) {
  const t = useTranslations("map");
  const tc = useTranslations("common");
  const format = useFormatter();
  const locale = useLocale();
  const mapRef = useRef<DhulkaMapHandle>(null);
  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS);
  const [panelOpen, setPanelOpen] = useState(false);
  const [selected, setSelected] = useState<{ layer: string; props: Record<string, unknown>; at?: [number, number] } | null>(null);
  const [cursor, setCursor] = useState<{ lng: number; lat: number } | null>(null);
  const [zoom, setZoom] = useState(initialView?.zoom ?? 12);
  const [search, setSearch] = useState<ComboOption[]>([]);
  const [showParcels, setShowParcels] = useState(true);
  const [buildingFilter, setBuildingFilter] = useState<"all" | "active" | "demolished">("all");
  // Measuring or editing a boundary: map clicks draw instead of opening details.
  const [edit, setEdit] = useState<EditTarget | null>(null);
  const toolActive = useRef(false);
  const onToolActive = useCallback((on: boolean) => {
    toolActive.current = on;
    if (on) setSelected(null);
  }, []);
  const endEdit = useCallback(() => setEdit(null), []);

  useEffect(() => {
    const m = mapRef.current?.getMap();
    if (!m) return;
    const apply = () => {
      for (const id of ["parcels-fill", "parcels-line", "parcels-label", "parcel-pins"]) if (m.getLayer(id)) m.setLayoutProperty(id, "visibility", showParcels ? "visible" : "none");
    };
    whenMapReady(m, apply);
  }, [showParcels]);

  useEffect(() => {
    const m = mapRef.current?.getMap();
    if (!m) return;
    const demolished = ["boolean", ["get", "demolished"], false];
    const filter = buildingFilter === "all" ? null : buildingFilter === "demolished" ? demolished : ["!", demolished];
    const apply = () => {
      for (const id of ["parcels-fill", "parcels-line", "parcels-label", "parcel-pins"]) if (m.getLayer(id)) m.setFilter(id, filter as FilterSpecification | null);
    };
    whenMapReady(m, apply);
  }, [buildingFilter]);

  // Per-viewer convenience: remember base map + layers in this browser.
  useEffect(() => {
    try {
      const saved = localStorage.getItem(PREFS_KEY);
      if (saved) setPrefs({ ...DEFAULT_PREFS, ...(JSON.parse(saved) as Prefs) });
    } catch {
      /* storage unavailable */
    }
  }, []);
  const updatePrefs = (next: Prefs) => {
    setPrefs(next);
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  };

  // Keep the view in the URL (?c=lng,lat,zoom) without re-rendering the page.
  const onViewChange = useCallback((v: MapView) => {
    setZoom(v.zoom);
    const url = new URL(window.location.href);
    url.searchParams.set("c", `${v.center[0].toFixed(5)},${v.center[1].toFixed(5)},${v.zoom.toFixed(2)}`);
    window.history.replaceState(null, "", url);
  }, []);

  const onFeatureClick = useCallback(
    (f: MapGeoJSONFeature | null, lngLat: { lng: number; lat: number }) => {
      setCursor(lngLat);
      if (toolActive.current) return;
      const raw = f?.sourceLayer ?? f?.layer.id;
      // A house pin and the parcel shape open the same details.
      const layer = raw === "parcel_pins" ? "parcels" : raw;
      // A house's box points at its pin (or where its shape was clicked).
      const at: [number, number] = f?.geometry.type === "Point" ? (f.geometry.coordinates as [number, number]) : [lngLat.lng, lngLat.lat];
      setSelected(f && layer ? { layer, props: f.properties, at } : null);
    },
    [],
  );

  // Each search result's district, to fall back to when the neighbourhood has no boundary and no land yet.
  const searchDistricts = useRef(new Map<string, string>());
  const searchNeighbourhoods = useCallback(
    async (q: string): Promise<ComboOption[]> => {
      const res = await searchNeighbourhoodsAction({ q, districtId: null });
      if (!res.ok) return [];
      for (const n of res.data) searchDistricts.current.set(n.id, n.district_id);
      return res.data.map((n) => ({
        value: n.id,
        label: `${locale === "so" ? n.name_so : n.name_en} · ${n.district_name_so}`,
        hint: `${n.district_code}-${n.code}${n.has_geom ? "" : " ·" + t("notMapped")}`,
      }));
    },
    [locale, t],
  );

  async function zoomTo(level: "neighbourhoods" | "districts", id: string, colour?: string) {
    const res = await getGeometryAction({ level, id });
    if (res.ok && res.data) {
      mapRef.current?.setHighlight(res.data.geometry, colour);
      mapRef.current?.fitBounds(res.data.bbox);
      return;
    }
    if (level !== "neighbourhoods") return;
    // No boundary drawn yet: go to the land recorded in the neighbourhood, else to its district.
    mapRef.current?.setHighlight(null);
    const land = await neighbourhoodLandBboxAction({ id });
    if (land.ok && land.data) return mapRef.current?.fitBounds(land.data, 18);
    const district = searchDistricts.current.get(id);
    if (district) await zoomTo("districts", district);
  }

  // The details of a clicked house (pin or shape), loaded when it is picked.
  type Summary = NonNullable<Extract<Awaited<ReturnType<typeof parcelSummaryAction>>, { ok: true }>["data"]>;
  const [summary, setSummary] = useState<Summary | null | "loading">(null);
  const parcelId = selected?.layer === "parcels" ? String(selected.props.id) : null;
  useEffect(() => {
    if (!parcelId) return setSummary(null);
    setSummary("loading");
    let live = true;
    void parcelSummaryAction({ id: parcelId }).then((r) => live && setSummary(r.ok ? r.data : null));
    return () => {
      live = false;
    };
  }, [parcelId]);

  // The size of a clicked district, section, sector or neighbourhood, worked out from its boundary.
  const AREA_LEVELS = ["districts", "sections", "sectors", "neighbourhoods"];
  const areaKey = selected && AREA_LEVELS.includes(selected.layer) ? `${selected.layer}:${String(selected.props.id)}` : null;
  const [size, setSize] = useState<{ m2: number; km: number } | null | "loading">(null);
  useEffect(() => {
    if (!areaKey) return setSize(null);
    const [level, id] = areaKey.split(":") as ["districts", string];
    setSize("loading");
    let live = true;
    void getGeometryAction({ level, id }).then((r) => live && setSize(r.ok && r.data ? measureShape(r.data.geometry) : null));
    return () => {
      live = false;
    };
  }, [areaKey]);
  const selectedColour = (layer: string, p: Record<string, unknown>) =>
    layer === "districts" ? districtColourFor(String(p.name_so ?? ""), String(p.name_en ?? "")) : LEGEND.find((l) => l.layer === layer)?.swatch ?? "#2563eb";

  // A house's details sit in a box beside its pin, joined by a line in the pin's colour.
  const houseAt = selected?.layer === "parcels" ? selected.at : undefined;
  const houseColour = (() => {
    const p = selected?.props ?? {};
    if (p.demolished === true || (summary && summary !== "loading" && summary.building_state === "demolished")) return PIN_COLOURS.demolished;
    if (p.partial === true || ["draft", "surveyed", "verified"].includes(String(p.status ?? ""))) return PIN_COLOURS.partial;
    const owes = summary && summary !== "loading" ? summary.late : p.owing === true;
    return owes ? PIN_COLOURS.owing : PIN_COLOURS.paid;
  })();
  const houseMap = houseAt ? mapRef.current?.getMap() : undefined;

  const name = (p: Record<string, unknown>) => String((locale === "so" ? p.name_so : p.name_en) || p.name_so || "");

  return (
    <div className="relative -mx-3 -my-5 h-[calc(100dvh-4rem)] sm:-mx-6 sm:-my-8 lg:-mx-10">
      <DhulkaMap
        ref={mapRef}
        className="absolute inset-0"
        initialView={initialView}
        initialBounds={extent}
        base={prefs.base}
        visible={prefs.visible}
        onFeatureClick={onFeatureClick}
        onViewChange={onViewChange}
        parcels={canViewParcels}
        pinsOnly
      />

      {/* Search */}
      <div className="absolute start-3 top-3 z-10 w-[min(360px,calc(100%-5rem))] rounded-md border bg-card-solid shadow-sm">
        <AsyncCombobox
          search={searchNeighbourhoods}
          value={search}
          onChange={(v) => {
            setSearch(v);
            if (v[0]) void zoomTo("neighbourhoods", v[0].value);
          }}
          placeholder={t("searchPlaceholder")}
          searchPlaceholder={tc("search")}
          emptyText={tc("noResults")}
        />
      </div>

      {/* Layers */}
      <div className="absolute end-3 top-3 z-10 flex flex-col items-end gap-2">
        <Button variant="outline" size="icon" className="bg-card-solid shadow-sm" onClick={() => setPanelOpen((o) => !o)} aria-expanded={panelOpen} aria-label={t("layers")}>
          <Layers aria-hidden />
        </Button>
        <MapTools mapRef={mapRef} edit={edit} onEditStart={setEdit} onEditEnd={endEdit} onActiveChange={onToolActive} canDraw={canEditLocations} districts={districts} />
        {panelOpen && (
          <div className="w-64 rounded-md border bg-card-solid p-4 shadow-sm">
            <div className="label-caps mb-2 text-muted-foreground">{t("baseMap")}</div>
            <div className="mb-4 grid grid-cols-2 gap-1 rounded-md border p-1">
              {(["streets", "satellite"] as const).map((b) => (
                <button
                  key={b}
                  type="button"
                  onClick={() => updatePrefs({ ...prefs, base: b })}
                  className={cn("rounded-sm px-2 py-1.5 text-xs font-medium", prefs.base === b ? "bg-primary text-primary-foreground" : "hover:bg-muted")}
                  aria-pressed={prefs.base === b}
                >
                  {t(`base_${b}`)}
                </button>
              ))}
            </div>
            <div className="label-caps mb-2 text-muted-foreground">{t("layers")}</div>
            <ul className="space-y-2">
              {LEGEND.map(({ layer, swatch, kind }) => (
                <li key={layer}>
                  <label className="flex items-center gap-2.5 text-sm">
                    <Checkbox
                      checked={prefs.visible[layer]}
                      onCheckedChange={(v) => updatePrefs({ ...prefs, visible: { ...prefs.visible, [layer]: v === true } })}
                    />
                    <Swatch colour={swatch} kind={kind} />
                    <span className="flex-1">{t(`layer_${layer}`)}</span>
                    {zoom < LAYER_MINZOOM[layer] && <span className="text-[10px] text-muted-foreground">{t("zoomIn")}</span>}
                  </label>
                </li>
              ))}
              {canViewParcels && (
                <li>
                  <label className="flex items-center gap-2.5 text-sm">
                    <Checkbox checked={showParcels} onCheckedChange={(v) => setShowParcels(v === true)} />
                    {/* Houses show as pins on the map, so the legend shows a pin. */}
                    <MapPin className="size-4 shrink-0 text-[#1d4ed8]" aria-hidden />
                    <span className="flex-1">{t("layer_parcels")}</span>
                    {zoom < 13 && <span className="text-[10px] text-muted-foreground">{t("zoomIn")}</span>}
                  </label>
                  <label className="mt-1.5 grid gap-1 ps-6 text-xs text-muted-foreground">
                    {t("buildingFilter")}
                    <NativeSelect className="h-8 text-xs" value={buildingFilter} onChange={(e) => setBuildingFilter(e.target.value as typeof buildingFilter)}>
                      <option value="all">{t("buildingAll")}</option>
                      <option value="active">{t("buildingActive")}</option>
                      <option value="demolished">{t("buildingDemolished")}</option>
                    </NativeSelect>
                  </label>
                  <ul className="mt-1.5 space-y-1 ps-6 text-xs text-muted-foreground">
                    <li className="flex items-center gap-2">
                      <Swatch colour={DEMOLISHED_COLOUR} kind="dot" />
                      {t("pinDemolished")}
                    </li>
                    <li className="flex items-center gap-2">
                      <Swatch colour={PIN_PAID} kind="dot" />
                      {t("pinPaid")}
                    </li>
                    <li className="flex items-center gap-2">
                      <Swatch colour={PIN_OWING} kind="dot" />
                      {t("pinOwing")}
                    </li>
                  </ul>
                </li>
              )}
            </ul>
            {districts.length > 0 && (
              <>
                <div className="label-caps mt-4 mb-2 text-muted-foreground">
                  {t("layer_districts")} ({districts.length})
                </div>
                <ul className="-mx-1 max-h-64 space-y-0.5 overflow-y-auto">
                  {districts.map((d) => {
                    const colour = districtColourFor(d.name_so, d.name_en);
                    return (
                      <li key={d.id}>
                        <button
                          type="button"
                          disabled={!d.has_geom && !canEditLocations}
                          onClick={() => (d.has_geom ? void zoomTo("districts", d.id, colour) : setEdit({ level: "districts", id: d.id, name: name(d), colour }))}
                          className="flex w-full items-center gap-2.5 rounded-sm px-1 py-1 text-start text-sm hover:bg-muted disabled:cursor-default disabled:opacity-60 disabled:hover:bg-transparent"
                        >
                          <span className="size-3 shrink-0 rounded-sm border" style={{ background: colour, borderColor: colour }} aria-hidden />
                          <span className="min-w-0 flex-1 truncate">{name(d)}</span>
                          {d.has_geom ? <Mono className="text-[10px] text-muted-foreground">{d.code}</Mono> : <span className="text-[10px] text-muted-foreground">{t("noBoundary")}</span>}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </div>
        )}
      </div>

      {/* Selected feature */}
      {selected &&
        ((body: React.ReactNode) =>
          houseAt && houseMap ? (
            <HouseCallout map={houseMap} at={houseAt} colour={houseColour}>
              {body}
            </HouseCallout>
          ) : (
            <aside className="absolute inset-x-3 bottom-12 z-10 rounded-md border bg-card-solid p-4 shadow-sm sm:start-auto sm:end-3 sm:w-80" aria-live="polite">
              {body}
            </aside>
          ))(
        <>
          <div className="mb-3 flex items-start justify-between gap-2">
            <div>
              <div className="label-caps text-flag">{t(`layer_${selected.layer as BoundaryLayer}`)}</div>
              <div className="text-base font-semibold">{name(selected.props)}</div>
            </div>
            <Button variant="ghost" size="icon-sm" onClick={() => setSelected(null)} aria-label={tc("close")}>
              <X aria-hidden />
            </Button>
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            {selected.props.code !== undefined && (
              <>
                <dt className="text-muted-foreground">{t("code")}</dt>
                <dd>
                  <Mono>
                    {selected.props.district_code ? `${String(selected.props.district_code)}-` : ""}
                    {String(selected.props.code)}
                  </Mono>
                </dd>
              </>
            )}
            {selected.props.district_name_so !== undefined && (
              <>
                <dt className="text-muted-foreground">{t("district")}</dt>
                <dd>{String(selected.props.district_name_so)}</dd>
              </>
            )}
            {selected.props.capacity !== undefined && selected.props.capacity !== null && (
              <>
                <dt className="text-muted-foreground">{t("capacity")}</dt>
                <dd className="tabular">{String(selected.props.capacity)}</dd>
              </>
            )}
            {selected.props.confidence !== undefined && (
              <>
                <dt className="text-muted-foreground">{t("pinAccuracy")}</dt>
                <dd>{t(`pin_${String(selected.props.confidence)}`)}</dd>
                <dt className="text-muted-foreground">{t("pinSource")}</dt>
                <dd className="text-xs text-muted-foreground">{String(selected.props.source ?? "—")}</dd>
              </>
            )}
            {selected.props.kind !== undefined && (
              <>
                <dt className="text-muted-foreground">{t("kind")}</dt>
                <dd>{t(`facility_${String(selected.props.kind)}`)}</dd>
              </>
            )}
          </dl>
          {areaKey && (
            <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
              <dt className="text-muted-foreground">{t("area")}</dt>
              <dd className="font-medium tabular-nums">{size === "loading" ? tc("loading") : size ? formatArea(size.m2) : t("noBoundary")}</dd>
              {size && size !== "loading" && (
                <>
                  <dt className="text-muted-foreground">{t("perimeter")}</dt>
                  <dd className="tabular-nums">{formatLength(size.km)}</dd>
                </>
              )}
            </dl>
          )}
          {areaKey && canEditLocations && size && size !== "loading" && (
            <div className="mt-3">
              <Button
                size="sm"
                variant="outline"
                onClick={() => setEdit({ level: selected.layer as EditTarget["level"], id: String(selected.props.id), name: name(selected.props), colour: selectedColour(selected.layer, selected.props) })}
              >
                <PencilRuler aria-hidden />
                {t("editBoundary")}
              </Button>
            </div>
          )}
          {selected.layer === "parcels" && (
            <div className="mt-1 space-y-3 text-sm">
              <p>
                <Mono>{String(selected.props.pun ?? t("noPun"))}</Mono>
              </p>
              {summary === "loading" ? (
                <p className="text-muted-foreground">{tc("loading")}</p>
              ) : summary ? (
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
                  <dt className="text-muted-foreground">{t("houseNo")}</dt>
                  <dd>{[fullHouseNo(summary.neighbourhood?.name_so, summary.house_no), summary.flat_no].filter(Boolean).join(" / ") || "—"}</dd>
                  {summary.building_state === "demolished" && (
                    <>
                      <dt className="text-muted-foreground">{t("buildingLabel")}</dt>
                      <dd className="font-medium">{t("buildingDemolishedOne")}</dd>
                    </>
                  )}
                  {summary.units > 0 && (
                    <>
                      <dt className="text-muted-foreground">{t("unitsLabel")}</dt>
                      <dd>{t(`units_${summary.layout}`, { count: summary.units })}</dd>
                    </>
                  )}
                  <dt className="text-muted-foreground">{t("owners")}</dt>
                  <dd>
                    {summary.owners.length === 0
                      ? "—"
                      : summary.owners.map((o) => (
                          <span key={o.name} className="block">
                            {o.name}
                            {o.phone && <span className="text-muted-foreground"> · {o.phone}</span>}
                          </span>
                        ))}
                  </dd>
                  <dt className="text-muted-foreground">{t("place")}</dt>
                  <dd>
                    {[summary.neighbourhood, summary.district]
                      .map((x) => (x ? (locale === "so" ? x.name_so : x.name_en) : null))
                      .filter(Boolean)
                      .join(", ") || "—"}
                  </dd>
                  <dt className="text-muted-foreground">{t("area")}</dt>
                  <dd className="tabular-nums">{summary.area_m2 != null ? `${summary.area_m2} m²` : "—"}</dd>
                  <dt className="text-muted-foreground">{t("account")}</dt>
                  <dd>
                    <Mono>{summary.account_no ?? "—"}</Mono>
                  </dd>
                  <dt className="text-muted-foreground">{t("status")}</dt>
                  <dd>{t(`parcel_${summary.status}`)}</dd>
                  <dt className="text-muted-foreground">{t("bills")}</dt>
                  {/* Red only when a bill is late or nothing was ever paid (as the pin); a bill not due yet shows as the next one. */}
                  <dd className={summary.late ? "font-medium text-danger" : "text-primary"}>
                    {summary.late
                      ? t("billsOwing", { amount: `$${summary.owed.toFixed(2)}` })
                      : summary.owed > 0 && summary.nextDue
                        ? t("billsNextDue", { amount: `$${summary.owed.toFixed(2)}`, date: format.dateTime(new Date(summary.nextDue), { dateStyle: "medium" }) })
                        : t("billsPaid")}
                  </dd>
                </dl>
              ) : (
                <p className="text-muted-foreground">{t(`parcel_${String(selected.props.status ?? "registered")}`)}</p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" asChild>
                  <Link href={`/parcels/${String(selected.props.id)}`}>{t("openParcel")}</Link>
                </Button>
                {canMarkDemolished && summary && summary !== "loading" && summary.status === "registered" && summary.building_state === "standing" && (
                  <Button size="sm" variant="outline" asChild>
                    <Link href={`/demolished?mark=${String(selected.props.id)}`}>{t("markDemolished")}</Link>
                  </Button>
                )}
              </div>
            </div>
          )}
          {selected.layer === "districts" && (
            <div className="mt-4">
              <Button
                size="sm"
                variant="outline"
                onClick={() => void zoomTo("districts", String(selected.props.id), districtColourFor(String(selected.props.name_so ?? ""), String(selected.props.name_en ?? "")))}
              >
                <MapPinned aria-hidden />
                {t("zoomTo")}
              </Button>
            </div>
          )}
          {selected.layer === "neighbourhoods" && (
            <div className="mt-4 flex gap-2">
              <Button size="sm" variant="outline" onClick={() => void zoomTo("neighbourhoods", String(selected.props.id))}>
                <MapPinned aria-hidden />
                {t("zoomTo")}
              </Button>
              {canEditLocations && (
                <Button size="sm" variant="outline" asChild>
                  <Link href={`/locations?level=neighbourhoods&q=${encodeURIComponent(String(selected.props.code))}&district=${String(selected.props.district_id)}`}>
                    {t("openInLocations")}
                  </Link>
                </Button>
              )}
            </div>
          )}
        </>,
        )}

      {/* Coordinates */}
      {cursor && (
        <div className="absolute start-1/2 bottom-3 z-10 -translate-x-1/2 rounded-sm bg-ink/85 px-2 py-1 font-mono text-[11px] text-ink-foreground">
          {cursor.lat.toFixed(6)}, {cursor.lng.toFixed(6)} · z{zoom.toFixed(1)}
        </div>
      )}

      {!extent && !houseAt && (
        <div className="absolute inset-x-3 top-16 z-10 mx-auto max-w-md rounded-md border bg-card-solid px-4 py-3 text-sm shadow-sm">
          {t("noBoundaries")}
        </div>
      )}
    </div>
  );
}

function Swatch({ colour, kind }: { colour: string; kind: "line" | "fill" | "dashed" | "dot" }) {
  if (kind === "dot") return <span className="size-2.5 rounded-full border border-white" style={{ background: colour }} aria-hidden />;
  if (kind === "fill") return <span className="h-3 w-4 border" style={{ background: `${colour}33`, borderColor: colour }} aria-hidden />;
  return (
    <span
      className="h-0 w-4"
      style={{ borderTop: `2px ${kind === "dashed" ? "dashed" : "solid"} ${colour}` }}
      aria-hidden
    />
  );
}
