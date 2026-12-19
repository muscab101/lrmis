"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { AppFailure, defineAction, unwrap } from "@/lib/server/action";

function refresh() {
  revalidatePath("/[locale]/parcels", "layout");
  revalidatePath("/[locale]/surveys", "layout");
}

/** Surveyors who work in a district, least busy first. */
export const districtSurveyorsAction = defineAction("surveys.zone_candidates", z.object({ districtId: z.uuid() }), async ({ districtId }, ctx) =>
  (unwrap(await ctx.supabase.rpc("district_surveyors", { p_district: districtId }), "surveyors") as { user_id: string; full_name: string; open_zones: number; open_tasks: number }[]).map(
    (s) => ({ ...s, open_zones: Number(s.open_zones), open_tasks: Number(s.open_tasks) }),
  ),
);

export const assignZoneAction = defineAction(
  "surveys.zone_assign",
  z.object({
    neighbourhoodId: z.uuid("validation.neighbourhood"),
    surveyorId: z.uuid("validation.surveyor"),
    note: z.string().trim().max(400, "validation.too_long").default(""),
  }),
  async (v, ctx) => {
    try {
      const id = unwrap(await ctx.supabase.rpc("survey_zone_assign", { p_neighbourhood: v.neighbourhoodId, p_surveyor: v.surveyorId, p_target: null, p_note: v.note }), "assign zone") as string;
      refresh();
      return { id };
    } catch (err) {
      if (err instanceof AppFailure && err.code === "VALIDATION") {
        const detail = String(err.values?.detail ?? "");
        throw new AppFailure("VALIDATION", err.values, { [detail === "surveyor" ? "surveyorId" : "target"]: [`validation.${detail}`] });
      }
      throw err;
    }
  },
);

/** Give an open zone to another surveyor; its land and target stay. */
export const reassignZoneAction = defineAction("surveys.zone_reassign", z.object({ id: z.uuid(), surveyorId: z.uuid("validation.surveyor") }), async (v, ctx) => {
  try {
    unwrap(await ctx.supabase.rpc("survey_zone_reassign", { p_id: v.id, p_surveyor: v.surveyorId }), "reassign zone");
  } catch (err) {
    if (err instanceof AppFailure && err.code === "VALIDATION") throw new AppFailure("VALIDATION", err.values, { surveyorId: ["validation.surveyor"] });
    throw err;
  }
  refresh();
  return null;
});

export const closeZoneAction = defineAction("surveys.zone_close", z.object({ id: z.uuid(), status: z.enum(["done", "cancelled"]) }), async (v, ctx) => {
  unwrap(await ctx.supabase.rpc("survey_zone_close", { p_id: v.id, p_status: v.status }), "close zone");
  refresh();
  return null;
});

const area = z.object({ level: z.enum(["district", "section", "sector", "neighbourhood"]), id: z.uuid("validation.neighbourhood") });

/** What a district, section, sector or neighbourhood has to remap: all the land, land placed by guess, land already given out. */
export const areaRemapSummaryAction = defineAction("parcels.remap_summary_area", area, async ({ level, id }, ctx) => {
  const rows = unwrap(await ctx.supabase.rpc("area_remap_summary", { p_level: level, p_id: id }), "remap summary") as { total: number; guessed: number; assigned: number }[];
  const r = rows[0];
  return { total: Number(r?.total ?? 0), guessed: Number(r?.guessed ?? 0), assigned: Number(r?.assigned ?? 0) };
});

/** Give the remapping of a whole district, section, sector or neighbourhood (or only its land placed by guess) to one surveyor. */
export const assignAreaRemapAction = defineAction(
  "parcels.remap_assign_area",
  area.extend({
    surveyorId: z.uuid("validation.surveyor"),
    note: z.string().trim().max(400, "validation.too_long").default(""),
    onlyGuessed: z.boolean().default(false),
  }),
  async (v, ctx) => {
    try {
      const count = Number(
        unwrap(
          await ctx.supabase.rpc("area_remap_assign", { p_level: v.level, p_id: v.id, p_surveyor: v.surveyorId, p_note: v.note || null, p_only_guessed: v.onlyGuessed }),
          "assign area remap",
        ),
      );
      refresh();
      return { count };
    } catch (err) {
      if (err instanceof AppFailure && err.code === "VALIDATION" && String(err.values?.detail ?? "") === "not_a_surveyor") {
        throw new AppFailure("VALIDATION", err.values, { surveyorId: ["validation.remapSurveyor"] });
      }
      throw err;
    }
  },
);
