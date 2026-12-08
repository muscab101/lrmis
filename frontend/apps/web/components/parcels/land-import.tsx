"use client";

import { Button } from "@dhulka/ui/button";
import { Card } from "@dhulka/ui/card";
import { StatusBadge } from "@dhulka/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@dhulka/ui/table";
import { Download, FileSpreadsheet, Upload } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { checkLandImportAction, importLandRowsAction, type ImportResult } from "@/app/[locale]/(staff)/parcels/import/actions";
import { Link } from "@/i18n/navigation";
import { COLUMN_HEADERS, type ImportColumn, type ImportRow } from "@/lib/land-import";

/** Rows saved per call; the page shows the progress between calls. */
const GROUP = 20;

/**
 * Land → Import from Excel: download the template, upload the file, see every row checked, then import the good rows.
 * Each row is saved like a new registration from the field form and placed by guess, to be remapped later.
 */
export function LandImport() {
  const t = useTranslations("parcels.import");
  const locale = useLocale() as "en" | "so";
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<string>("");
  const [checking, setChecking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [rows, setRows] = useState<ImportRow[] | null>(null);
  const [missing, setMissing] = useState<ImportColumn[]>([]);
  const [tooMany, setTooMany] = useState(false);
  const [results, setResults] = useState<Map<number, ImportResult>>(new Map());
  const [running, setRunning] = useState(false);
  const [onlyProblems, setOnlyProblems] = useState(false);

  const ready = rows?.filter((r) => r.payload && !results.get(r.row)?.ok) ?? [];
  const bad = rows?.filter((r) => !r.payload) ?? [];
  const done = [...results.values()].filter((r) => r.ok);
  const failed = [...results.values()].filter((r) => !r.ok);

  const check = async (f: File) => {
    setProblem(null);
    setRows(null);
    setMissing([]);
    setResults(new Map());
    setFile(f.name);
    if (!/\.xlsx$/i.test(f.name)) return setProblem(t("xlsxOnly"));
    if (f.size > 7 * 1024 * 1024) return setProblem(t("tooBig"));
    setChecking(true);
    try {
      const bytes = new Uint8Array(await f.arrayBuffer());
      let bin = "";
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      const r = await checkLandImportAction({ name: f.name, data: btoa(bin) });
      if (!r.ok) return setProblem(r.error.fieldErrors?.file?.[0] === "validation.xlsx_unreadable" ? t("unreadable") : t("checkFailed"));
      setRows(r.data.rows);
      setMissing(r.data.missingColumns);
      setTooMany(r.data.tooMany);
    } finally {
      setChecking(false);
    }
  };

  const run = async () => {
    setRunning(true);
    try {
      const todo = ready.map((r) => r.payload!);
      for (let i = 0; i < todo.length; i += GROUP) {
        const r = await importLandRowsAction({ file, rows: todo.slice(i, i + GROUP) });
        if (!r.ok) {
          setProblem(t("importFailed"));
          break;
        }
        setResults((prev) => {
          const next = new Map(prev);
          for (const x of r.data) next.set(x.row, x);
          return next;
        });
      }
    } finally {
      setRunning(false);
    }
  };

  const errorText = (code: string) => (t.has(`errors.${code}`) ? t(`errors.${code}`) : t("errors.unknown", { code }));
  const shown = (rows ?? []).filter((r) => !onlyProblems || !r.payload || results.get(r.row)?.ok === false);

  return (
    <div className="space-y-5">
      {/* 1. The template, 2. the file. */}
      <Card className="space-y-4 p-5">
        <ol className="text-muted-foreground list-decimal space-y-1 ps-5 text-sm">
          <li>{t("step1")}</li>
          <li>{t("step2")}</li>
          <li>{t("step3")}</li>
          <li>{t("step4")}</li>
        </ol>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <a href={`/api/land-import/template?locale=${locale}`} download>
              <Download aria-hidden />
              {t("template")}
            </a>
          </Button>
          <Button type="button" onClick={() => input.current?.click()} disabled={checking || running}>
            <Upload aria-hidden />
            {checking ? t("checking") : t("upload")}
          </Button>
          <input
            ref={input}
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void check(f);
            }}
          />
        </div>
        <p className="text-muted-foreground text-xs">{t("columnsHint", { columns: Object.values(COLUMN_HEADERS).map((c) => c[locale]).join(" · ") })}</p>
        {problem && (
          <p role="alert" className="text-danger text-sm">
            {problem}
          </p>
        )}
        {missing.length > 0 && (
          <p role="alert" className="text-danger text-sm">
            {t("missingColumns", { columns: missing.map((c) => COLUMN_HEADERS[c][locale]).join(", ") })}
          </p>
        )}
        {tooMany && <p className="text-status-pending text-sm">{t("tooMany")}</p>}
      </Card>

      {/* 3. Every row checked; 4. import the good ones. */}
      {rows && rows.length > 0 && (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
            <div className="flex items-center gap-2 text-sm">
              <FileSpreadsheet className="size-4" aria-hidden />
              <span className="font-medium">{file}</span>
              <span className="text-muted-foreground">
                {t("summary", { total: rows.length, ready: rows.length - bad.length, bad: bad.length })}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={onlyProblems} onChange={(e) => setOnlyProblems(e.target.checked)} />
                {t("onlyProblems")}
              </label>
              <Button type="button" onClick={() => void run()} disabled={running || ready.length === 0}>
                {running ? t("importing", { done: done.length + failed.length, total: done.length + failed.length + ready.length }) : t("import", { count: ready.length })}
              </Button>
            </div>
          </div>
          {(done.length > 0 || failed.length > 0) && (
            <p className="bg-muted/50 border-b px-4 py-2 text-sm">
              {t("result", { done: done.length, failed: failed.length, existing: done.filter((d) => d.ownerExisting).length })}{" "}
              {done.length > 0 && (
                <Link href="/parcels/yet-to-register?tab=zones&job=remap" className="text-primary underline">
                  {t("toRemapping")}
                </Link>
              )}
            </p>
          )}
          <div className="max-h-[70vh] overflow-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-14">{t("row")}</TableHead>
                  <TableHead>{COLUMN_HEADERS.ownerName[locale]}</TableHead>
                  <TableHead>{COLUMN_HEADERS.phone[locale]}</TableHead>
                  <TableHead>{t("place")}</TableHead>
                  <TableHead>{COLUMN_HEADERS.buildingType[locale]}</TableHead>
                  <TableHead className="text-end">{t("size")}</TableHead>
                  <TableHead>{t("status")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((r) => {
                  const res = results.get(r.row);
                  return (
                    <TableRow key={r.row}>
                      <TableCell className="text-muted-foreground tabular-nums">{r.row}</TableCell>
                      <TableCell>
                        <div>{r.ownerName}</div>
                        <div className="text-muted-foreground text-xs">{r.ownerType}</div>
                      </TableCell>
                      <TableCell className="tabular-nums">{r.payload?.ownerPhone ?? r.phone}</TableCell>
                      <TableCell>
                        <div>{[r.district, r.neighbourhood].filter(Boolean).join(" · ")}</div>
                        <div className="text-muted-foreground text-xs">{r.houseNo && t("house", { no: r.payload?.houseNo ?? r.houseNo })}</div>
                      </TableCell>
                      <TableCell>
                        <div>{r.buildingType}</div>
                        {Number(r.upperStoreys) > 0 && <div className="text-muted-foreground text-xs">{t("upper", { count: Number(r.upperStoreys) })}</div>}
                      </TableCell>
                      <TableCell className="text-end tabular-nums">
                        {r.width} × {r.length}
                      </TableCell>
                      <TableCell>
                        {res?.ok ? (
                          <div className="space-y-0.5">
                            <StatusBadge tone="approved">{t("saved")}</StatusBadge>
                            <Link href={`/parcels/${res.parcelId}`} className="block font-mono text-xs underline">
                              {res.pun}
                            </Link>
                            {res.ownerExisting && <div className="text-muted-foreground text-xs">{t("existingOwner")}</div>}
                          </div>
                        ) : res ? (
                          <div className="space-y-0.5">
                            <StatusBadge tone="rejected">{t("notSaved")}</StatusBadge>
                            <div className="text-danger text-xs">{errorText(res.error ?? "unknown")}</div>
                          </div>
                        ) : r.payload ? (
                          <StatusBadge tone="pending">{t("ready")}</StatusBadge>
                        ) : (
                          <div className="space-y-0.5">
                            <StatusBadge tone="rejected">{t("fix")}</StatusBadge>
                            {r.errors.map((e) => (
                              <div key={e} className="text-danger text-xs">
                                {errorText(e)}
                              </div>
                            ))}
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </Card>
      )}
      {rows && rows.length === 0 && missing.length === 0 && <p className="text-muted-foreground text-sm">{t("empty")}</p>}
    </div>
  );
}
