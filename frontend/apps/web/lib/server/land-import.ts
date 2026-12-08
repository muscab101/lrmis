import "server-only";
import ExcelJS from "exceljs";
import { LAND_USES } from "@dhulka/core/schemas";
import { COLUMN_HEADERS, IMPORT_COLUMNS, type ImportLookups } from "@/lib/land-import";
import { unwrap } from "@/lib/server/action";
import { myDistricts } from "@/lib/server/scope";
import { createClient } from "@/lib/supabase/server";
import en from "@/messages/en.json";
import so from "@/messages/so.json";

/** Everything a row is matched against: the user's districts and their neighbourhoods, owner, building and land types. */
export async function importLookups(): Promise<ImportLookups> {
  const supabase = await createClient();
  const districts = await myDistricts();
  const ids = districts.map((d) => d.id);
  // Neighbourhoods come 1,000 at a time.
  const neighbourhoods: ImportLookups["neighbourhoods"] = [];
  for (let from = 0; ids.length; from += 1000) {
    const page = unwrap(
      await supabase.from("neighbourhoods").select("id, district_id, code, name_so, name_en").is("deleted_at", null).in("district_id", ids).order("code").range(from, from + 999),
      "neighbourhoods",
    ) as ImportLookups["neighbourhoods"];
    neighbourhoods.push(...page);
    if (page.length < 1000) break;
  }
  const [ownerTypes, buildingTypes] = await Promise.all([
    supabase.from("owner_types").select("id, name_so, name_en").eq("active", true).order("sort").then((r) => unwrap(r, "owner types") as ImportLookups["ownerTypes"]),
    supabase
      .from("building_types")
      .select("name_so, name_en, layout, grade_code")
      .eq("active", true)
      .in("layout", ["house", "flats"])
      .not("grade_code", "is", null)
      .order("sort")
      .then((r) => unwrap(r, "building types") as ImportLookups["buildingTypes"]),
  ]);
  const landUses = LAND_USES.map((code) => ({ code, name_en: en.stage.landUses[code], name_so: so.stage.landUses[code] }));
  return { districts, neighbourhoods, ownerTypes, buildingTypes, landUses };
}

/** The first sheet's cells as text (dates and formulas as their shown value). At most `maxRows` rows. */
export async function readSheet(data: Buffer, maxRows: number): Promise<string[][]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(data as unknown as ArrayBuffer);
  const ws = wb.worksheets[0];
  if (!ws) return [];
  const out: string[][] = [];
  ws.eachRow({ includeEmpty: false }, (row, n) => {
    if (out.length > maxRows) return;
    const cells: string[] = [];
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      cells[col - 1] = cell.text ?? "";
    });
    // Keep each row at its sheet position (blank rows in between count as empty).
    while (out.length < n - 1) out.push([]);
    out.push(Array.from(cells, (c) => c ?? ""));
  });
  return out;
}

/** The template: the columns to fill, one example row, and a Lists sheet with every name the system knows. */
export async function importTemplate(locale: "en" | "so"): Promise<Buffer> {
  const l = await importLookups();
  const name = (x: { name_so: string; name_en: string }) => (locale === "so" ? x.name_so : x.name_en);
  const wb = new ExcelJS.Workbook();
  wb.creator = "LRMIS";
  const ws = wb.addWorksheet(locale === "so" ? "Dhul" : "Land");
  const header = ws.addRow(IMPORT_COLUMNS.map((c) => COLUMN_HEADERS[c][locale]));
  header.font = { bold: true };
  header.eachCell((cell) => {
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEFF3F8" } };
  });
  const d = l.districts[0];
  const nb = d ? l.neighbourhoods.find((n) => n.district_id === d.id) : undefined;
  ws.addRow([
    "Faadumo Cali Warsame",
    "+252615550301",
    l.ownerTypes[0] ? name(l.ownerTypes[0]) : "",
    d ? name(d) : "",
    nb?.code ?? "",
    "07",
    l.buildingTypes.find((b) => b.layout === "house") ? name(l.buildingTypes.find((b) => b.layout === "house")!) : "",
    12,
    15,
    0,
    name(l.landUses[0]!),
  ]).font = { color: { argb: "FF888888" }, italic: true };
  ws.columns.forEach((c) => (c.width = 22));
  ws.views = [{ state: "frozen", ySplit: 1 }];

  // The names to use, one list per column.
  const lists = wb.addWorksheet(locale === "so" ? "Liisaska" : "Lists");
  const cols: [string, string[]][] = [
    [COLUMN_HEADERS.ownerType[locale], l.ownerTypes.map(name)],
    [COLUMN_HEADERS.district[locale], l.districts.map(name)],
    [COLUMN_HEADERS.buildingType[locale], l.buildingTypes.map(name)],
    [COLUMN_HEADERS.landType[locale], l.landUses.map(name)],
    [`${COLUMN_HEADERS.district[locale]} → ${COLUMN_HEADERS.neighbourhood[locale]}`, []],
  ];
  lists.addRow(cols.map(([h]) => h)).font = { bold: true };
  const nbhdRows = l.neighbourhoods.map((n) => {
    const dist = l.districts.find((x) => x.id === n.district_id);
    return `${dist ? name(dist) : ""} → ${n.code}`;
  });
  const height = Math.max(...cols.map(([, v]) => v.length), nbhdRows.length);
  for (let i = 0; i < height; i++) lists.addRow([...cols.slice(0, 4).map(([, v]) => v[i] ?? ""), nbhdRows[i] ?? ""]);
  lists.columns.forEach((c) => (c.width = 28));

  // Drop-down lists on the Land sheet for the columns with fixed names (rows 2–5,000), one rule per column.
  const rules = (ws as unknown as { dataValidations: { add: (range: string, v: ExcelJS.DataValidation) => void } }).dataValidations;
  const drop = (sheetCol: string, listCol: string, n: number) => {
    if (n) rules.add(`${sheetCol}2:${sheetCol}5000`, { type: "list", allowBlank: true, formulae: [`'${lists.name}'!$${listCol}$2:$${listCol}$${n + 1}`] });
  };
  drop("C", "A", l.ownerTypes.length);
  drop("D", "B", l.districts.length);
  drop("G", "C", l.buildingTypes.length);
  drop("K", "D", l.landUses.length);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
