"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { checkRows, type ImportColumn, type ImportRow } from "@/lib/land-import";
import { AppFailure, defineAction } from "@/lib/server/action";
import { importLookups, readSheet } from "@/lib/server/land-import";

/** Rows one file may have. */
const MAX_ROWS = 5000;
/** About 7 MB of Excel (sent as base64). */
const MAX_BASE64 = 10_000_000;

/** Step 1: read the Excel file and check every row with the field form's rules. Nothing is saved. */
export const checkLandImportAction = defineAction(
  "parcels.import_check",
  z.object({ name: z.string().trim().max(200), data: z.string().max(MAX_BASE64, "validation.file_too_big") }),
  async (v): Promise<{ rows: ImportRow[]; missingColumns: ImportColumn[]; tooMany: boolean }> => {
    if (!/\.xlsx$/i.test(v.name)) throw new AppFailure("VALIDATION", undefined, { file: ["validation.xlsx_only"] });
    let cells: string[][];
    try {
      cells = await readSheet(Buffer.from(v.data, "base64"), MAX_ROWS + 1);
    } catch {
      throw new AppFailure("VALIDATION", undefined, { file: ["validation.xlsx_unreadable"] });
    }
    const tooMany = cells.length - 1 > MAX_ROWS;
    const out = checkRows(cells.slice(0, MAX_ROWS + 1), await importLookups());
    return { ...out, tooMany };
  },
);

const payload = z.object({
  row: z.number().int().min(2),
  districtId: z.uuid(),
  neighbourhoodId: z.uuid(),
  houseNo: z.string().trim().min(1).max(40),
  propertyType: z.string().trim().min(1).max(40),
  landUse: z.string().trim().max(40),
  plotWidthM: z.number().positive().max(5000),
  plotLengthM: z.number().positive().max(5000),
  upperStoreys: z.number().int().min(0).max(100),
  ownerName: z.string().trim().min(3).max(200),
  ownerPhone: z.string().regex(/^\+[1-9]\d{7,14}$/),
  ownerTypeId: z.uuid(),
});

export interface ImportResult {
  row: number;
  ok: boolean;
  parcelId?: string;
  pun?: string;
  ownerExisting?: boolean;
  /** Why the row wasn't saved (an error code from the database). */
  error?: string;
}

/** Step 2: save checked rows, a few at a time (the page sends them in groups and shows the progress). */
export const importLandRowsAction = defineAction(
  "parcels.import_rows",
  z.object({ file: z.string().trim().max(200), rows: z.array(payload).min(1).max(25) }),
  async (v, ctx): Promise<ImportResult[]> => {
    const out: ImportResult[] = [];
    for (const r of v.rows) {
      const { data, error } = await ctx.supabase.rpc("land_import_row", {
        p: {
          district_id: r.districtId,
          neighbourhood_id: r.neighbourhoodId,
          house_no: r.houseNo,
          property_type: r.propertyType,
          land_use: r.landUse,
          plot_width_m: r.plotWidthM,
          plot_length_m: r.plotLengthM,
          upper_storeys: r.upperStoreys,
          owner_name: r.ownerName,
          owner_phone: r.ownerPhone,
          owner_type_id: r.ownerTypeId,
          file: v.file,
          row: r.row,
        },
      });
      if (error) {
        // "CONFLICT: house_no_taken" → "house_no_taken"; anything else as it came.
        const m = /^[A-Z_]+(?::\s*([a-z_]+))?/.exec(error.message ?? "");
        out.push({ row: r.row, ok: false, error: m?.[1] ?? m?.[0]?.toLowerCase() ?? "unknown" });
        continue;
      }
      const d = data as { parcel_id: string; pun: string; owner_existing: boolean };
      out.push({ row: r.row, ok: true, parcelId: d.parcel_id, pun: d.pun, ownerExisting: d.owner_existing });
    }
    revalidatePath("/[locale]/parcels", "layout");
    return out;
  },
);
