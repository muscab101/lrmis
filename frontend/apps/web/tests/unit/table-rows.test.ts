import { describe, expect, it } from "vitest";
import { rowsChoice } from "@/lib/table-rows";

describe("rows in a table", () => {
  it("keeps a choice on the list and falls back to 15", () => {
    expect(["15", "20", "50", "100"].map(rowsChoice)).toEqual([15, 20, 50, 100]);
    expect([undefined, "", "0", "-5", "7", "100000", "abc"].map(rowsChoice)).toEqual([15, 15, 15, 15, 15, 15, 15]);
  });
});
