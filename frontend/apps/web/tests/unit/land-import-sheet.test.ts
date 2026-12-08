import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { readSheet } from "@/lib/server/land-import";

describe("reading an uploaded .xlsx", () => {
  it("numbers, a phone typed as a number and a blank row come back as text in place", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Land");
    ws.addRow(["Owner name", "Phone", "Width (m)"]);
    ws.addRow(["Faadumo Cali", 615550301, 12.5]);
    ws.addRow([]);
    ws.addRow(["Axmed Nuur", "+252615550302", 10]);
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const cells = await readSheet(buf, 100);
    expect(cells).toEqual([
      ["Owner name", "Phone", "Width (m)"],
      ["Faadumo Cali", "615550301", "12.5"],
      [],
      ["Axmed Nuur", "+252615550302", "10"],
    ]);
  });
});
