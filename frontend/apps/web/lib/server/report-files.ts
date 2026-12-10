import "server-only";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import ExcelJS from "exceljs";
import { jsPDF } from "jspdf";
import { autoTable } from "jspdf-autotable";
import { code128 } from "./barcode";
import type { Cell, CellKind, ReportTable } from "./report-table";

/** What the report shows: period, place, filters, totals ("Label: value" lines become a label and its value). */
export interface ReportMeta {
  lines: string[];
  /** The language of the file's own wording (header, details, footer). */
  locale?: string;
  /** Who made the file. */
  by?: string | null;
}

const AUTHORITY = "Dowladda Hoose ee Muqdisho · Mogadishu Municipality";
const NAVY: [number, number, number] = [11, 26, 58];

/** The file's own wording, in the reader's language (same names as the printed invoice). */
const WORDS = {
  en: {
    org: "Mogadishu Municipality",
    tagline: "Land registry and tax bills · Mogadishu",
    report: "REPORT",
    details: "About this report",
    ref: "Reference",
    preparedOn: "Prepared on",
    preparedBy: "Prepared by",
    rows: "Rows",
  },
  so: {
    org: "Dowladda Hoose ee Muqdisho",
    tagline: "Diiwaanka dhulka iyo biilasha canshuurta · Muqdisho",
    report: "WARBIXIN",
    details: "Ku saabsan warbixintan",
    ref: "Tixraac",
    preparedOn: "La diyaariyay",
    preparedBy: "Waxaa diyaariyay",
    rows: "Safaf",
  },
};
const words = (locale?: string) => (locale === "so" ? WORDS.so : WORDS.en);

/** The report's details as label and value: its own lines, then when, by whom, how many rows and its reference. */
function detailPairs(table: ReportTable, meta: ReportMeta, ref: string, withRef = true): [string | null, string][] {
  const w = words(meta.locale);
  const own = meta.lines.map((line): [string | null, string] => {
    const at = line.indexOf(": ");
    return at > 0 && at < 40 ? [line.slice(0, at), line.slice(at + 2)] : [null, line];
  });
  return [
    ...own,
    [w.preparedOn, dateTime.format(new Date())],
    ...(meta.by ? [[w.preparedBy, meta.by] as [string, string]] : []),
    [w.rows, plain.format(table.rows.length)],
    // The PDF shows the reference by its barcode; the spreadsheet writes it out.
    ...(withRef ? [[w.ref, ref] as [string, string]] : []),
  ];
}

/** A reference for one printed report: RPT-YYYYMMDD-HHMM-XXXX (Mogadishu time), printed as its barcode and in the footer. */
function reportReference(): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Africa/Mogadishu",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date())
      .map((x) => [x.type, x.value]),
  );
  return `RPT-${p.year}${p.month}${p.day}-${p.hour}${p.minute}-${randomBytes(2).toString("hex").toUpperCase()}`;
}

let emblem: Promise<string | null> | null = null;
/** The Banadir emblem as a data URL (read once). */
function banadirEmblem(): Promise<string | null> {
  emblem ??= readFile(path.join(process.cwd(), "public/brand/banadir-emblem-256.png"))
    .then((b) => `data:image/png;base64,${b.toString("base64")}`)
    .catch(() => null);
  return emblem;
}

const TZ = "Africa/Mogadishu";
const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const plain = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
// sv-SE gives "2026-10-01 13:00".
const dateTime = new Intl.DateTimeFormat("sv-SE", {
  timeZone: TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

const numeric = (k: CellKind) => k === "money" || k === "int" || k === "num" || k === "pct";

/** The cell as text, the way it reads on paper. */
export function cellText(v: Cell, kind: CellKind): string {
  if (v === null || v === "") return "";
  switch (kind) {
    case "money":
      return money.format(Number(v));
    case "int":
    case "num":
      return plain.format(Number(v));
    case "pct":
      return `${plain.format(Number(v))} %`;
    case "datetime":
      return dateTime.format(new Date(String(v)));
    default:
      return String(v);
  }
}

/** Neutralise spreadsheet formulas in text cells (same rule as the CSV exports). */
const safeText = (s: string) => (/^[=+\-@\t\r]/.test(s) ? `'${s}` : s);

export async function reportXlsx(table: ReportTable, meta: ReportMeta): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "LRMIS";
  wb.created = new Date();
  const ws = wb.addWorksheet(table.title.slice(0, 31).replace(/[\\/?*[\]:]/g, " "));
  const w = words(meta.locale);
  const ref = reportReference();
  const last = table.columns.length + 1;
  const navy = "FF0B1A3A";
  // Header like the printed invoice: emblem, the municipality and its line; the report's name and reference.
  const band = (text: string, font: Partial<ExcelJS.Font>, height: number, indent = 0) => {
    const row = ws.addRow([text]);
    row.height = height;
    ws.mergeCells(row.number, 1, row.number, last);
    row.getCell(1).font = font;
    row.getCell(1).alignment = { vertical: "middle", horizontal: "left", indent };
    return row;
  };
  band(w.org, { bold: true, size: 15, color: { argb: navy } }, 26, 6);
  band(w.tagline, { size: 9, color: { argb: "FF555555" } }, 16, 6);
  const titleRow = band(`${w.report} · ${table.title}`, { bold: true, size: 13, color: { argb: navy } }, 24, 6);
  for (let c = 1; c <= last; c++) titleRow.getCell(c).border = { bottom: { style: "medium", color: { argb: navy } } };
  const logo = await banadirEmblem();
  if (logo) {
    const img = wb.addImage({ base64: logo, extension: "png" });
    ws.addImage(img, { tl: { col: 0.1, row: 0.15 }, ext: { width: 58, height: 58 } });
  }
  // About this report: one label and value a row, on a light panel.
  ws.addRow([]);
  band(w.details, { bold: true, size: 9, color: { argb: "FF555555" } }, 16);
  for (const [label, value] of detailPairs(table, meta, ref)) {
    const row = ws.addRow([label ?? "", safeText(value)]);
    ws.mergeCells(row.number, 2, row.number, last);
    row.getCell(1).font = { size: 9, color: { argb: "FF666666" } };
    row.getCell(2).font = { size: 9, bold: true, color: { argb: navy } };
    row.getCell(2).alignment = { horizontal: "left", wrapText: false };
    for (let c = 1; c <= last; c++) row.getCell(c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF3F6FA" } };
  }
  ws.addRow([]);
  const header = ws.addRow(["#", ...table.columns.map((c) => c.label)]);
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.height = 20;
  header.eachCell((cell) => {
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: navy } };
    cell.alignment = { vertical: "middle" };
  });
  const headerRow = header.number;

  const value = (v: Cell, kind: CellKind): ExcelJS.CellValue => {
    if (v === null || v === "") return null;
    if (numeric(kind)) return kind === "pct" ? Number(v) / 100 : Number(v);
    if (kind === "date") return new Date(`${v}T00:00:00Z`);
    if (kind === "datetime") return cellText(v, kind);
    return safeText(String(v));
  };
  table.rows.forEach((r, n) =>
    ws.addRow([n + 1, ...r.map((v, i) => value(v, table.columns[i]!.kind))]),
  );
  if (table.totals) {
    const t = ws.addRow([
      null,
      ...table.totals.map((v, i) =>
        v === null
          ? null
          : i === 0 && !table.columns[0]!.sum
            ? String(v)
            : value(v, table.columns[i]!.kind),
      ),
    ]);
    t.font = { bold: true };
    t.eachCell((cell) => (cell.border = { top: { style: "thin", color: { argb: "FF999999" } } }));
  }

  ws.getColumn(1).width = Math.max(4, String(table.rows.length).length + 2, ...detailPairs(table, meta, ref).map(([l]) => (l ?? "").length + 2));
  table.columns.forEach((c, i) => {
    const col = ws.getColumn(i + 2);
    col.numFmt =
      c.kind === "money"
        ? '"$"#,##0.00'
        : c.kind === "pct"
          ? "0.0%"
          : c.kind === "int"
            ? "#,##0"
            : c.kind === "num"
              ? "#,##0.##"
              : c.kind === "date"
                ? "yyyy-mm-dd"
                : "@";
    const longest = Math.max(
      c.label.length,
      ...table.rows.slice(0, 500).map((r) => cellText(r[i] ?? null, c.kind).length),
    );
    col.width = Math.min(Math.max(longest + 2, 8), 48);
  });
  ws.views = [{ state: "frozen", ySplit: headerRow, showGridLines: false }];
  ws.headerFooter.oddFooter = `&L&8LRMIS · ${AUTHORITY} · ${ref}&R&8&P / &N`;
  if (table.rows.length > 0)
    ws.autoFilter = {
      from: { row: headerRow, column: 1 },
      to: { row: headerRow, column: table.columns.length + 1 },
    };
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** The report as an A4 PDF: a header like the printed invoice, a panel about the report with its barcode, numbered rows. */
export async function reportPdf(table: ReportTable, meta: ReportMeta): Promise<ArrayBuffer> {
  const doc = new jsPDF({
    orientation: table.columns.length > 6 ? "landscape" : "portrait",
    unit: "pt",
    format: "a4",
  });
  const margin = 36;
  const { width: pageW } = doc.internal.pageSize;
  const ref = reportReference();
  const logo = await banadirEmblem();

  const w = words(meta.locale);
  const right = pageW - margin;

  // Header like the printed invoice: emblem, the municipality and its line on the left; the report on the right.
  const logoSize = 52;
  const textX = logo ? margin + logoSize + 12 : margin;
  if (logo) doc.addImage(logo, "PNG", margin, margin - 4, logoSize, logoSize);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  doc.setTextColor(...NAVY);
  doc.text(w.org, textX, margin + 16);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(90);
  doc.text(w.tagline, textX, margin + 30);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(120);
  doc.text(w.report, right, margin + 4, { align: "right", charSpace: 1.5 });
  doc.setFontSize(15);
  doc.setTextColor(...NAVY);
  const titleLines = doc.splitTextToSize(table.title, pageW / 2 - margin) as string[];
  doc.text(titleLines, right, margin + 20, { align: "right" });
  doc.setFont("courier", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(80);
  const refY = margin + 20 + (titleLines.length - 1) * 16 + 14;
  doc.text(ref, right, refY, { align: "right" });

  const ruleY = Math.max(margin + logoSize + 4, refY + 10);
  doc.setDrawColor(...NAVY);
  doc.setLineWidth(1.6);
  doc.line(margin, ruleY, right, ruleY);

  // About this report: label and value pairs on a light panel, the reference's barcode on its right.
  const pairs = detailPairs(table, meta, ref, false);
  const barW = 150;
  const panelX = margin;
  const panelW = right - margin;
  const pad = 10;
  const cols = pairs.length > 6 && panelW > 600 ? 2 : 1;
  const colW = (panelW - pad * 2 - barW - 16) / cols;
  const labelW = 92;
  doc.setFontSize(8.5);
  const cells = pairs.map(([label, value]) => {
    doc.setFont("helvetica", "bold");
    const lines = doc.splitTextToSize(value, colW - (label ? labelW : 0) - 6) as string[];
    return { label, lines, h: lines.length * 11 + 3 };
  });
  const perCol = Math.ceil(cells.length / cols);
  const colHeights = Array.from({ length: cols }, (_, c) => cells.slice(c * perCol, (c + 1) * perCol).reduce((s, x) => s + x.h, 0));
  const titleH = 16;
  const panelY = ruleY + 12;
  const panelH = Math.max(Math.max(...colHeights) + titleH + pad * 2, 70);
  doc.setFillColor(243, 246, 250);
  doc.setDrawColor(220, 226, 235);
  doc.setLineWidth(0.6);
  doc.roundedRect(panelX, panelY, panelW, panelH, 5, 5, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(110);
  doc.text(w.details.toUpperCase(), panelX + pad, panelY + pad + 6, { charSpace: 0.8 });
  for (let c = 0; c < cols; c++) {
    let y = panelY + pad + titleH + 6;
    const x0 = panelX + pad + c * colW;
    for (const cell of cells.slice(c * perCol, (c + 1) * perCol)) {
      if (cell.label) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8.5);
        doc.setTextColor(110);
        doc.text(cell.label, x0, y, { maxWidth: labelW - 6 });
      }
      doc.setFont("helvetica", "bold");
      doc.setTextColor(...NAVY);
      doc.text(cell.lines, x0 + (cell.label ? labelW : 0), y);
      y += cell.h;
    }
  }

  // The reference as a barcode, on the right of the panel.
  const bars = code128(ref);
  const modules = bars.reduce((a, b) => a + b, 0);
  const unit = barW / modules;
  const barX = right - pad - barW;
  const barH = 30;
  const barY = panelY + (panelH - barH - 12) / 2;
  doc.setFillColor(255, 255, 255);
  doc.rect(barX - 6, barY - 6, barW + 12, barH + 22, "F");
  doc.setFillColor(0, 0, 0);
  let x = barX;
  bars.forEach((b, i) => {
    if (i % 2 === 0) doc.rect(x, barY, b * unit, barH, "F");
    x += b * unit;
  });
  doc.setFont("courier", "normal");
  doc.setFontSize(8);
  doc.setTextColor(0);
  doc.text(ref, barX + barW / 2, barY + barH + 10, { align: "center" });
  const tableY = panelY + panelH + 14;

  const align = (k: CellKind): "right" | "left" => (numeric(k) ? "right" : "left");
  autoTable(doc, {
    startY: tableY,
    // Later pages: room for the report's name and reference on top.
    margin: { top: margin + 22, left: margin, right: margin, bottom: margin + 10 },
    // A row number first: 1, 2, 3 …
    head: [
      [
        { content: "#", styles: { halign: "right" } },
        ...table.columns.map((c) => ({ content: c.label, styles: { halign: align(c.kind) } })),
      ],
    ],
    body: table.rows.map((r, n) => [
      { content: String(n + 1), styles: { halign: "right", textColor: 110 } },
      ...r.map((v, i) => ({
        content: cellText(v, table.columns[i]!.kind),
        styles: { halign: align(table.columns[i]!.kind) },
      })),
    ]),
    foot: table.totals
      ? [
          [
            { content: "", styles: { halign: "right" } },
            ...table.totals.map((v, i) => ({
              content:
                v === null
                  ? ""
                  : i === 0 && !table.columns[0]!.sum
                    ? String(v)
                    : cellText(v, table.columns[i]!.kind),
              styles: { halign: align(table.columns[i]!.kind) },
            })),
          ],
        ]
      : undefined,
    columnStyles: { 0: { cellWidth: Math.max(22, String(table.rows.length).length * 6 + 14) } },
    showFoot: "lastPage",
    theme: "grid",
    styles: {
      font: "helvetica",
      fontSize: table.columns.length > 8 ? 7.5 : 8.5,
      cellPadding: 4,
      overflow: "linebreak",
      lineColor: 220,
      lineWidth: 0.5,
    },
    headStyles: { fillColor: NAVY, textColor: 255, fontStyle: "bold" },
    footStyles: { fillColor: [239, 243, 248], textColor: 0, fontStyle: "bold" },
    alternateRowStyles: { fillColor: [250, 250, 250] },
  });

  const pages = doc.getNumberOfPages();
  const { width, height } = doc.internal.pageSize;
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    if (p > 1) {
      // A slim header on later pages: the report and its reference.
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      doc.setTextColor(...NAVY);
      doc.text(`${w.org} · ${table.title}`, margin, margin + 4);
      doc.setFont("courier", "normal");
      doc.setFontSize(8);
      doc.setTextColor(90);
      doc.text(ref, width - margin, margin + 4, { align: "right" });
      doc.setDrawColor(...NAVY);
      doc.setLineWidth(0.8);
      doc.line(margin, margin + 10, width - margin, margin + 10);
    }
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(120);
    doc.text(`LRMIS · ${AUTHORITY} · ${ref}`, margin, height - margin / 2);
    doc.text(`${p} / ${pages}`, width - margin, height - margin / 2, { align: "right" });
  }
  return doc.output("arraybuffer");
}
