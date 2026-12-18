import "server-only";
import { createClient } from "@/lib/supabase/server";
import { unwrap } from "./action";

export interface ZoneRow {
  id: string;
  neighbourhood_id: string;
  code: string;
  name_so: string;
  name_en: string;
  district_id: string;
  district_so: string;
  district_en: string;
  surveyor_id: string;
  surveyor: string | null;
  target: number;
  note: string | null;
  status: "open" | "done" | "cancelled";
  assigned_at: string;
  assigned_by: string | null;
  recorded: number;
  partial: number;
  registered: number;
}

/** Finished: closed by hand, or every house of its target is recorded (the same rule as private.zone_full, migration 0372). */
export const zoneFinished = (z: Pick<ZoneRow, "status" | "recorded" | "target">) => z.status !== "open" || z.recorded >= z.target;

/** Survey zones with progress. `mine`: only the ones assigned to the caller. "open" leaves out finished zones. */
export async function listZones(mine: boolean, status: "open" | "any" = "open") {
  const supabase = await createClient();
  const rows = unwrap(await supabase.rpc("survey_zone_list", { p_mine: mine, p_status: status }), "zones") as ZoneRow[];
  const zones = rows.map((r) => ({ ...r, recorded: Number(r.recorded), partial: Number(r.partial), registered: Number(r.registered) }));
  return status === "open" ? zones.filter((z) => !zoneFinished(z)) : zones;
}

export interface ZonePlace {
  id: string;
  parent: string;
  code: string;
  name_so: string;
  name_en: string;
}

/** Sections, sectors and neighbourhoods (with capacity) for the cascading pickers, in the caller's districts. */
export async function zonePlaces(districtIds: string[]) {
  const supabase = await createClient();
  if (districtIds.length === 0) return { sections: [], sectors: [], neighbourhoods: [] };
  type Place = { id: string; parent: string; code: string; name_so: string; name_en: string };
  // All ~5,300 neighbourhoods in one answer (the plain list stops at 1,000 rows a request).
  const data = unwrap(await supabase.rpc("zone_places_all", { p_districts: districtIds }), "places") as {
    sections: Place[];
    sectors: Place[];
    neighbourhoods: (Place & { capacity: number | null })[];
  };
  return data;
}

export interface RemapZoneRow {
  neighbourhood_id: string;
  code: string;
  name_so: string;
  name_en: string;
  district_id: string;
  district_so: string;
  district_en: string;
  surveyor_id: string;
  surveyor: string | null;
  total: number;
  done: number;
  /** Still to remap and placed on the map by guess. */
  guessed: number;
  assigned_at: string;
  last_at: string;
  assigned_by: string | null;
  note: string | null;
  /** The first plot still to remap: Open goes straight to its map when it is the only one left. */
  first_open: string | null;
}

/** Remapping work by neighbourhood and surveyor: plots given, plots remapped. Finished work only when asked. */
export async function listRemapZones(mine: boolean, withDone = false) {
  const supabase = await createClient();
  const rows = unwrap(await supabase.rpc("remap_zone_list", { p_mine: mine, p_with_done: withDone }), "remap zones") as RemapZoneRow[];
  return rows.map((r) => ({ ...r, total: Number(r.total), done: Number(r.done), guessed: Number(r.guessed) }));
}

export interface UnmappedLandRow {
  id: string;
  pun: string;
  house_no: string | null;
  owners: string | null;
  area_m2: number | null;
  property_type: string | null;
  neighbourhood_id: string | null;
  nbhd_code: string | null;
  nbhd_so: string | null;
  nbhd_en: string | null;
  district_so: string;
  district_en: string;
  remap_status: string | null;
  surveyor_id: string | null;
  surveyor: string | null;
  created_at: string;
}

export const UNMAPPED_PAGE = 50;

/**
 * Land with no real map yet (placed by guess, e.g. imported from Excel): everywhere the caller works or in one area,
 * waiting, given out, or all. Also how many there are in the area (all, waiting, given out).
 */
export async function listUnmappedLand(area: { level: string; id: string } | null, state: "all" | "waiting" | "assigned", page: number) {
  const supabase = await createClient();
  const rows = unwrap(
    await supabase.rpc("unmapped_land_list", {
      p_level: area?.level ?? null,
      p_id: area?.id ?? null,
      p_state: state,
      p_limit: UNMAPPED_PAGE,
      p_offset: (page - 1) * UNMAPPED_PAGE,
    }),
    "land without a map",
  ) as (UnmappedLandRow & { total: number; waiting: number; assigned: number })[];
  // An empty page still says how many there are in the area.
  const first =
    rows[0] ??
    (state !== "all" || page > 1
      ? ((unwrap(await supabase.rpc("unmapped_land_list", { p_level: area?.level ?? null, p_id: area?.id ?? null, p_state: "all", p_limit: 1, p_offset: 0 }), "land without a map") as {
          total: number;
          waiting: number;
          assigned: number;
        }[])[0] ?? null)
      : null);
  return {
    rows: rows.map(({ total: _t, waiting: _w, assigned: _a, ...r }) => ({ ...r, area_m2: r.area_m2 === null ? null : Number(r.area_m2) })),
    counts: first ? { all: Number(first.total), waiting: Number(first.waiting), assigned: Number(first.assigned) } : null,
  };
}
