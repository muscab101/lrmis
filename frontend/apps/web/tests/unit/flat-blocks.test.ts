import { describe, expect, it } from "vitest";
import { buildFlats } from "@/components/parcels/flats-inputs";
import { startUnits } from "@/components/parcels/land-units-inputs";

describe("flats in several buildings", () => {
  const base = { ...startUnits("flats"), ownership: "each" as const };

  it("one building keeps 01, 02…; every floor is the whole built area", () => {
    const rows = buildFlats({ ...base, levels: "2", perFloor: ["1", "2"], footprint: "100" });
    expect(rows.map((r) => [r.no, r.floor, r.own])).toEqual([
      ["01", "0", "100"],
      ["02", "1", "50"],
      ["03", "1", "50"],
    ]);
  });

  it("A, B: flats numbered per building, sized from each building's built area", () => {
    const rows = buildFlats({
      ...base,
      blocks: [
        { name: "A", levels: "1", perFloor: ["2"], footprint: "100" },
        { name: "B", levels: "2", perFloor: ["1", "1"], footprint: "60" },
      ],
    });
    expect(rows.map((r) => [r.no, r.block, r.floor, r.own])).toEqual([
      ["A01", "A", "0", "50"],
      ["A02", "A", "0", "50"],
      ["B01", "B", "0", "60"],
      ["B02", "B", "1", "60"],
    ]);
    // The database takes 1–6 letters or numbers as a flat number.
    expect(rows.every((r) => /^[A-Z0-9]{1,6}$/.test(r.no))).toBe(true);
  });

  it("a size typed by hand and the owner stay when the buildings are laid out again", () => {
    const v = {
      ...base,
      blocks: [
        { name: "A", levels: "1", perFloor: ["2"], footprint: "100" },
        { name: "B", levels: "1", perFloor: ["1"], footprint: "40" },
      ],
    };
    const rows = buildFlats(v);
    rows[1] = { ...rows[1]!, own: "70", sized: true, ownerName: "Ali" };
    const again = buildFlats({ ...v, units: rows, blocks: [...v.blocks.slice(0, 1), { name: "B", levels: "1", perFloor: ["1"], footprint: "50" }] });
    expect(again[1]).toMatchObject({ no: "A02", own: "70", sized: true, ownerName: "Ali" });
    expect(again[2]).toMatchObject({ no: "B01", own: "50" });
  });
});
