import { describe, expect, it } from "vitest";
import { checkRows, matchHeaders, normalizeHouseNo, normalizePhone, type ImportLookups } from "@/lib/land-import";

const lookups: ImportLookups = {
  districts: [{ id: "d-hodan", code: "HDN", name_so: "Hodan", name_en: "Hodan" }],
  neighbourhoods: [{ id: "n-1", district_id: "d-hodan", code: "HDAGCG01", name_so: "HDAGCG01", name_en: "HDAGCG01" }],
  ownerTypes: [{ id: "ot-owner", name_so: "Shakhsi", name_en: "Owner" }],
  buildingTypes: [
    { name_so: "Villa", name_en: "Villa", layout: "house", grade_code: "villa" },
    { name_so: "Dabaq", name_en: "Storey building", layout: "flats", grade_code: "storey" },
  ],
  landUses: [
    { code: "residential", name_so: "Deegaan", name_en: "Residential" },
    { code: "commercial", name_so: "Ganacsi", name_en: "Commercial" },
  ],
};
const header = ["Owner name", "Phone", "Owner type", "District", "Neighbourhood", "House No", "Building type", "Width (m)", "Length (m)", "Upper storeys", "Land type"];
const good = ["Faadumo Cali", "0615550301", "Owner", "hodan", "hdagcg01", "7", "Villa", "12", "15", "", "Residential"];

describe("Excel land import: reading and checking rows", () => {
  it("phones become +252…; House No 7 becomes 07", () => {
    expect(["615550301", "0615550301", "252615550301", "00252615550301", "+252 61 555 0301"].map(normalizePhone)).toEqual(Array(5).fill("+252615550301"));
    expect(normalizePhone("12")).toBeNull();
    expect(normalizeHouseNo("7")).toBe("07");
    expect(normalizeHouseNo("12A")).toBe("12A");
  });

  it("headers in English, Somali or the owner's own words", () => {
    expect(matchHeaders(["Magaca mulkiilaha", "Telefoon", "Degmo", "width"])).toEqual({ ownerName: 0, phone: 1, district: 2, width: 3 });
    expect(matchHeaders(["Owner's name", "Phone number"])).toEqual({ ownerName: 0, phone: 1 });
  });

  it("a good row is matched to the system's names, case and spaces don't matter", () => {
    const { rows } = checkRows([header, good], lookups);
    expect(rows[0]!.errors).toEqual([]);
    expect(rows[0]!.payload).toEqual({
      row: 2, districtId: "d-hodan", neighbourhoodId: "n-1", houseNo: "07", propertyType: "villa", landUse: "residential",
      plotWidthM: 12, plotLengthM: 15, upperStoreys: 0, ownerName: "Faadumo Cali", ownerPhone: "+252615550301", ownerTypeId: "ot-owner",
    });
  });

  it("each problem is named; empty rows are skipped; a House No twice in the file is caught", () => {
    const bad = ["Al", "12", "Boss", "Hodan", "Nowhere", "", "Castle", "0", "x", "2", "Farm"];
    const { rows } = checkRows([header, bad, [], good, good], lookups);
    expect(rows.map((r) => r.row)).toEqual([2, 4, 5]);
    expect(rows[0]!.errors).toEqual(["owner_name", "phone", "owner_type", "neighbourhood", "house_no", "building_type", "width", "length", "land_type"]);
    expect(rows[0]!.payload).toBeNull();
    expect(rows[2]!.errors).toEqual(["house_no_twice"]);
  });

  it("storeys: a Storey building needs 1 or more; a house can't have any", () => {
    const storey = (upper: string) => checkRows([header, [...good.slice(0, 6), "Storey building", "12", "15", upper, "Residential"]], lookups).rows[0]!;
    expect(storey("0").errors).toEqual(["storey_needs_upper"]);
    expect(storey("3").payload?.upperStoreys).toBe(3);
    const villa = checkRows([header, [...good.slice(0, 9), "2", "Residential"]], lookups).rows[0]!;
    expect(villa.errors).toEqual(["upper_not_building"]);
  });

  it("a missing column is reported before any row", () => {
    const out = checkRows([header.filter((h) => h !== "Phone"), good], lookups);
    expect(out.missingColumns).toEqual(["phone"]);
    expect(out.rows).toEqual([]);
  });
});
