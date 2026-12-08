/**
 * Land → Import from Excel: reading the sheet and checking each row with the field form's rules (owner, 2026-12-08).
 * Pure functions (no database), so the check is the same on the server and in tests. Each good row is then saved by
 * public.land_import_row, which registers it exactly like the field form and places it by guess for Remapping.
 */

/** The columns, in the template's order. */
export const IMPORT_COLUMNS = [
  "ownerName",
  "phone",
  "ownerType",
  "district",
  "neighbourhood",
  "houseNo",
  "buildingType",
  "width",
  "length",
  "upperStoreys",
  "landType",
] as const;
export type ImportColumn = (typeof IMPORT_COLUMNS)[number];

/** The template's header names (English and Somali) and other names a column may have in an owner's own file. */
export const COLUMN_HEADERS: Record<ImportColumn, { en: string; so: string; also: string[] }> = {
  ownerName: { en: "Owner name", so: "Magaca mulkiilaha", also: ["owner", "owner's name", "owner full name", "owner's full name", "full name", "name", "magaca", "mulkiilaha"] },
  phone: { en: "Phone", so: "Telefoon", also: ["phone number", "owner phone", "mobile", "tel", "telefoonka", "lambarka telefoonka"] },
  ownerType: { en: "Owner type", so: "Nooca mulkiilaha", also: ["type of owner"] },
  district: { en: "District", so: "Degmo", also: ["degmada"] },
  neighbourhood: { en: "Neighbourhood", so: "Xaafad", also: ["neighborhood", "xaafadda", "zone"] },
  houseNo: { en: "House No", so: "Lambarka guriga", also: ["house number", "house", "guriga", "house no."] },
  buildingType: { en: "Building type", so: "Nooca dhismaha", also: ["house type", "property type", "type of building"] },
  width: { en: "Width (m)", so: "Ballac (m)", also: ["width", "ballac", "ballaca"] },
  length: { en: "Length (m)", so: "Dherer (m)", also: ["length", "dherer", "dhererka"] },
  upperStoreys: { en: "Upper storeys", so: "Dabaqyada sare", also: ["upper floors", "storeys", "floors", "dabaqyo"] },
  landType: { en: "Land type", so: "Nooca dhulka", also: ["land use", "use"] },
};

/** Lower case, letters and digits only: "Owner's name" → "ownersname". */
export const headerKey = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");
/** Names compared loosely: case, spaces, hyphens and dots don't matter. */
export const nameKey = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[\s\-_.'’/]+/g, "").trim();

/** Which column each header cell is (by position); unknown headers are left out. */
export function matchHeaders(header: string[]): Partial<Record<ImportColumn, number>> {
  const out: Partial<Record<ImportColumn, number>> = {};
  header.forEach((h, i) => {
    const k = headerKey(h);
    if (!k) return;
    const col = IMPORT_COLUMNS.find((c) => {
      const names = [COLUMN_HEADERS[c].en, COLUMN_HEADERS[c].so, ...COLUMN_HEADERS[c].also];
      return names.some((n) => headerKey(n) === k);
    });
    if (col && out[col] === undefined) out[col] = i;
  });
  return out;
}

/** A Somali number as the system keeps it (+252…): 615550199, 0615550199, 252615550199, 00252… and +252… all work. */
export function normalizePhone(raw: string): string | null {
  let s = raw.replace(/[\s()\-.]/g, "");
  if (!s) return null;
  if (s.startsWith("00")) s = `+${s.slice(2)}`;
  else if (s.startsWith("252")) s = `+${s}`;
  else if (/^0\d{9}$/.test(s)) s = `+252${s.slice(1)}`;
  else if (/^[1-9]\d{7,8}$/.test(s)) s = `+252${s}`;
  return /^\+[1-9]\d{7,14}$/.test(s) ? s : null;
}

/** House numbers as the field form keeps them: 7 → 07; anything else as typed. */
export const normalizeHouseNo = (raw: string) => {
  const s = raw.trim();
  return /^\d$/.test(s) ? `0${s}` : s;
};

export interface ImportLookups {
  districts: { id: string; code: string; name_so: string; name_en: string }[];
  neighbourhoods: { id: string; district_id: string; code: string; name_so: string; name_en: string }[];
  ownerTypes: { id: string; name_so: string; name_en: string }[];
  /** Valuation → Building types: one house, or a building with one owner (a compound can't be imported). */
  buildingTypes: { name_so: string; name_en: string; layout: "house" | "flats"; grade_code: string }[];
  /** Land types: the code and its names. */
  landUses: { code: string; name_so: string; name_en: string }[];
}

export type ImportError =
  | "owner_name"
  | "phone"
  | "owner_type"
  | "district"
  | "neighbourhood"
  | "house_no"
  | "building_type"
  | "width"
  | "length"
  | "upper_storeys"
  | "storey_needs_upper"
  | "upper_not_building"
  | "land_type"
  | "house_no_twice";

/** One row as read and checked: what it says, what it was matched to, and what's wrong with it. */
export interface ImportRow {
  /** The Excel row number. */
  row: number;
  ownerName: string;
  phone: string;
  ownerType: string;
  district: string;
  neighbourhood: string;
  houseNo: string;
  buildingType: string;
  width: string;
  length: string;
  upperStoreys: string;
  landType: string;
  errors: ImportError[];
  /** What is sent to save the row (only when it has no errors). */
  payload: ImportPayload | null;
}

export interface ImportPayload {
  row: number;
  districtId: string;
  neighbourhoodId: string;
  houseNo: string;
  propertyType: string;
  landUse: string;
  plotWidthM: number;
  plotLengthM: number;
  upperStoreys: number;
  ownerName: string;
  ownerPhone: string;
  ownerTypeId: string;
}

const byName = <T extends { name_so: string; name_en: string; code?: string }>(list: T[], value: string) => {
  const k = nameKey(value);
  if (!k) return undefined;
  return list.find((x) => nameKey(x.name_en) === k || nameKey(x.name_so) === k || (x.code !== undefined && nameKey(x.code) === k));
};

const number = (raw: string) => {
  const s = raw.trim().replace(",", ".").replace(/\s*m$/i, "");
  if (s === "") return Number.NaN;
  return Number(s);
};

/** Read the sheet's rows (the first row is the header) and check each one. Empty rows are skipped. */
export function checkRows(cells: string[][], lookups: ImportLookups): { rows: ImportRow[]; missingColumns: ImportColumn[] } {
  const [header = [], ...body] = cells;
  const at = matchHeaders(header);
  // Upper storeys may be left out (0 for all); every other column is needed.
  const missingColumns = IMPORT_COLUMNS.filter((c) => c !== "upperStoreys" && at[c] === undefined);
  if (missingColumns.length) return { rows: [], missingColumns };

  const seenHouse = new Set<string>();
  const rows: ImportRow[] = [];
  body.forEach((line, i) => {
    const get = (c: ImportColumn) => (at[c] === undefined ? "" : String(line[at[c]!] ?? "").trim());
    const r: ImportRow = {
      row: i + 2,
      ownerName: get("ownerName").replace(/\s+/g, " "),
      phone: get("phone"),
      ownerType: get("ownerType"),
      district: get("district"),
      neighbourhood: get("neighbourhood"),
      houseNo: get("houseNo"),
      buildingType: get("buildingType"),
      width: get("width"),
      length: get("length"),
      upperStoreys: get("upperStoreys"),
      landType: get("landType"),
      errors: [],
      payload: null,
    };
    if (IMPORT_COLUMNS.every((c) => !get(c))) return;

    const e = r.errors;
    if (r.ownerName.length < 3) e.push("owner_name");
    const phone = normalizePhone(r.phone);
    if (!phone) e.push("phone");
    const ownerType = byName(lookups.ownerTypes, r.ownerType);
    if (!ownerType) e.push("owner_type");
    const district = byName(lookups.districts, r.district);
    if (!district) e.push("district");
    const nbhd = district ? byName(lookups.neighbourhoods.filter((n) => n.district_id === district.id), r.neighbourhood) : undefined;
    if (district && !nbhd) e.push("neighbourhood");
    const houseNo = normalizeHouseNo(r.houseNo);
    if (!houseNo || houseNo.length > 40) e.push("house_no");
    const type = byName(lookups.buildingTypes, r.buildingType);
    if (!type) e.push("building_type");
    const width = number(r.width);
    if (!(width > 0 && width <= 5000)) e.push("width");
    const length = number(r.length);
    if (!(length > 0 && length <= 5000)) e.push("length");
    const upper = r.upperStoreys === "" ? 0 : number(r.upperStoreys);
    if (!(Number.isInteger(upper) && upper >= 0 && upper <= 100)) e.push("upper_storeys");
    // A storey building has at least one storey above the ground floor, as in the field form.
    else if (type?.grade_code === "storey" && upper < 1) e.push("storey_needs_upper");
    // One house has no storeys above it here: that is a Storey building (or an Apartment with one owner).
    else if (type?.layout === "house" && upper > 0) e.push("upper_not_building");
    const use = r.landType === "" ? lookups.landUses.find((u) => u.code === "residential") : byName(lookups.landUses, r.landType);
    if (!use) e.push("land_type");
    // The same House No twice in one neighbourhood in this file.
    if (nbhd && houseNo) {
      const k = `${nbhd.id}|${nameKey(houseNo)}`;
      if (seenHouse.has(k)) e.push("house_no_twice");
      seenHouse.add(k);
    }

    if (!e.length && district && nbhd && type && ownerType && use && phone) {
      r.payload = {
        row: r.row,
        districtId: district.id,
        neighbourhoodId: nbhd.id,
        houseNo,
        propertyType: type.grade_code,
        landUse: use.code,
        plotWidthM: width,
        plotLengthM: length,
        // Only a building has storeys above the ground floor.
        upperStoreys: type.layout === "flats" ? upper : 0,
        ownerName: r.ownerName,
        ownerPhone: phone,
        ownerTypeId: ownerType.id,
      };
    }
    rows.push(r);
  });
  return { rows, missingColumns: [] };
}
