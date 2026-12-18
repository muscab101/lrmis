import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import QRCode from "qrcode";
import { getCertificateMarks } from "@/lib/server/certificate-marks";
import { capName } from "@/lib/cap-name";
import { fullHouseNo } from "@/lib/house-no";
import { type DocumentDetail, watermarkLine, type WatermarkFacts } from "@/lib/server/certificates";
import { type CertificateDesign, getCertificateDesign } from "@/lib/server/certificate-design";
import { ParcelMapSvg } from "./parcel-map-svg";
import { SignBlock } from "./sign-block";

// Security seals, different on every certificate: their places and turns come from the certificate's own check code,
// so no two certificates carry the same pattern and a copy of one does not match another.
type Seal = { x: number; y: number; size: number; rotate: number; opacity: number };
const TURNS = [45, 90, -45, -90, 135, -135];

function sealsFor(code: string): Seal[] {
  // A small repeatable random from the code (the same certificate always gets the same pattern).
  let h = 2166136261;
  for (const c of code) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const rand = () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
  const turn = () => TURNS[Math.floor(rand() * TURNS.length)]!;
  // Small ones are darker, big ones fainter, so none hides the text.
  const seal = (x: number, y: number): Seal => {
    const size = 6 + rand() * 12;
    return { x, y, size, rotate: turn(), opacity: size < 10 ? 0.4 : 0.16 };
  };
  // The page area inside the frame (mm) and its centre.
  const [left, right, top, bottom] = [18, 192, 30, 270];
  const [cx, cy] = [105, 150];
  const count = 12 + Math.floor(rand() * 6);
  const layouts: (() => Seal[])[] = [
    // Scattered across the page.
    () =>
      Array.from({ length: count }, () =>
        seal(left + rand() * (right - left), top + rand() * (bottom - top)),
      ),
    // Along a diagonal, corner to corner (either way).
    () => {
      const down = rand() < 0.5;
      return Array.from({ length: count }, (_, i) => {
        const t = (i + 0.5) / count;
        return seal(
          left + t * (right - left) + rand() * 12 - 6,
          (down ? top + t * (bottom - top) : bottom - t * (bottom - top)) + rand() * 12 - 6,
        );
      });
    },
    // A ring around the middle.
    () => {
      const r = 55 + rand() * 25;
      const start = rand() * Math.PI;
      return Array.from({ length: count }, (_, i) => {
        const a = start + (i / count) * Math.PI * 2;
        return seal(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 1.25);
      });
    },
    // An X across the page.
    () =>
      Array.from({ length: count }, (_, i) => {
        const t = ((i >> 1) + 0.5) / Math.ceil(count / 2);
        const x = left + t * (right - left);
        return seal(x, i % 2 ? top + t * (bottom - top) : bottom - t * (bottom - top));
      }),
    // A wave from side to side, in two rows.
    () =>
      Array.from({ length: count }, (_, i) => {
        const t = ((i >> 1) + 0.5) / Math.ceil(count / 2);
        const row = i % 2 ? 105 : 195;
        return seal(left + t * (right - left), row + Math.sin(t * Math.PI * 3 + row) * 22);
      }),
  ];
  const middle = layouts[Math.floor(rand() * layouts.length)]!();
  // Only two on the frame (6 mm in from the edge), at places that differ each time.
  const onFrame = (): Seal => {
    const side = Math.floor(rand() * 4);
    const along = rand();
    const [x, y] =
      side === 0
        ? [10 + along * 190, 6]
        : side === 1
          ? [204, 10 + along * 277]
          : side === 2
            ? [10 + along * 190, 291]
            : [6, 10 + along * 277];
    return { x, y, size: 7 + rand() * 3, rotate: turn(), opacity: 0.55 };
  };
  return [onFrame(), onFrame(), ...middle];
}

/** Title certificate on two A4 pages (bilingual headings; the year's tax on the second), rendered from the document's frozen snapshot. */
export async function CertificateSheet({
  doc,
  verifyUrl,
  watermarkFacts,
  servedBy,
}: {
  doc: DocumentDetail;
  verifyUrl: string;
  watermarkFacts?: WatermarkFacts;
  /** The staff member printing it. */
  servedBy?: string | null;
}) {
  const t = await getTranslations("documents");
  const ts = await getTranslations("stage");
  const tc = await getTranslations("common");
  const tm = await getTranslations("signatureStamp");
  const to = await getTranslations("owners");
  // The official signature and office stamp set by an admin (Admin → Signature and stamp).
  const marks = await getCertificateMarks();
  // How certificates look (Admin → Certificate design).
  const design = await getCertificateDesign();
  const format = await getFormatter();
  const lang = await getLocale();
  const s = doc.snapshot;
  const qr = await QRCode.toString(verifyUrl, {
    type: "svg",
    margin: 0,
    errorCorrectionLevel: "M",
    color: { dark: "#0b1a3a", light: "#ffffff" },
  });
  const name = (o: { name_so: string; name_en: string } | null | undefined) =>
    o ? (lang === "so" ? o.name_so : o.name_en) : "—";
  const vertices = (s.geom.coordinates[0] ?? []).slice(0, -1);
  const mark = await watermarkLine(doc, lang, watermarkFacts);
  const usd = (n: number) =>
    format.number(Number(n), { style: "currency", currency: "USD", minimumFractionDigits: 2 });
  const day = (d: string) =>
    format.dateTime(new Date(`${d.slice(0, 10)}T12:00:00Z`), {
      dateStyle: "long",
      timeZone: "UTC",
    });
  // Yearly certificates carry their tax year; older ones cover the year they were issued in.
  const year = s.tax_year ?? new Date(doc.issued_at).getUTCFullYear();
  const validTo = s.valid_to ?? doc.expires_at;
  // The tax paid box lists the year's tax bills; the service charge is not shown there.
  const bills = (s.bills ?? []).filter((b) => b.code !== "service_charge");
  const val = s.valuation;
  const facts: [string, string][] = [
    ["PUN", s.pun],
    [t("account"), s.account_no ?? "—"],
    [t("district"), name(s.district)],
    [t("neighbourhood"), name(s.neighbourhood)],
    // The house number with its neighbourhood code (KRWJXL07 01); older certificates take it from the register.
    [t("houseNo"), fullHouseNo(s.neighbourhood?.code, s.house_no ?? watermarkFacts?.house_no) ?? "—"],
    [
      t("area"),
      s.area_m2 != null
        ? `${format.number(Number(s.area_m2), { maximumFractionDigits: 2 })} m²`
        : "—",
    ],
    [t("landUse"), ts(`landUses.${s.land_use}`)],
    [t("plot"), s.plot_no ?? "—"],
    [
      t("registered"),
      s.registered_at ? format.dateTime(new Date(s.registered_at), { dateStyle: "long" }) : "—",
    ],
  ];
  return (
    <div className="mx-auto flex w-[210mm] flex-col gap-6 print:gap-0">
    <CertificatePage code={`${doc.verify_code}${doc.serial}`} design={design} mark={mark} first>
      <header className="relative grid grid-cols-[1fr_auto_1fr] items-center gap-4">
        {/* eslint-disable-next-line @next/next/no-img-element -- print, static asset */}
        <img src="/brand/banadir-emblem-256.png" alt="" className="size-20 object-contain" />
        <div className="text-center">
          <p className="text-[13px] font-semibold">{t("republic")}</p>
          <p className="text-[12px]">{tc("orgName")}</p>
          <h1 className="mt-2 text-[24px] font-semibold leading-tight tracking-tight">
            {design.title_so ?? t("certificateTitleSo")}
          </h1>
          <p className="text-[14px] font-medium text-(--cert)">{design.title_en ?? t("certificateTitleEn")}</p>
        </div>
        <div className="text-end">
          <p className="text-[9px] text-neutral-500">{t("serial")}</p>
          <p className="font-mono text-[11px] font-semibold">{doc.serial}</p>
        </div>
      </header>

      {/* Which tax year this certificate covers, and where it sits in the land's line of certificates. */}
      <section className="relative mt-4 flex items-center justify-between gap-4 rounded-md border border-(--cert)/30 bg-(--cert)/[0.04] px-4 py-2.5">
        <div className="flex items-baseline gap-3">
          <p className="text-[10px] font-semibold text-(--cert)">
            {t("taxYear")}
          </p>
          <p className="text-[26px] font-bold tabular-nums leading-none tracking-tight">{year}</p>
        </div>
        <div className="text-end text-[10px] leading-snug">
          <p className="font-semibold">
            {t("validRange", {
              from: day(s.valid_from ?? `${year}-01-01`),
              to: day(validTo ?? `${year}-12-31`),
            })}
          </p>
          <p className="text-neutral-600">
            {s.previous
              ? `${t("sequence", { n: s.sequence ?? 2 })} · ${t("follows", { serial: s.previous.serial, year: s.previous.tax_year })}`
              : (s.sequence ?? 1) > 1
                ? t("sequence", { n: s.sequence! })
                : t("firstCertificate")}
          </p>
          {s.previous && (
            <p className="text-neutral-600">
              {s.changes?.length
                ? t("changedSince", { list: s.changes.map((c) => t(`changes.${c}`)).join(", ") })
                : t("sameAsBefore")}
            </p>
          )}
        </div>
      </section>

      <p className="relative mt-4 text-center text-[11px] text-neutral-700">{t("certifies")}</p>

      <section className="relative mt-3">
        <p className="text-[10px] font-semibold text-neutral-500">
          {t("owners")}
        </p>
        <table className="mt-1 w-full border-collapse">
          <thead>
            <tr className="border-b border-neutral-300 text-[10px] text-neutral-500">
              <th className="py-1 text-start font-medium">{t("name")}</th>
              <th className="py-1 text-start font-medium">{t("motherName")}</th>
              <th className="py-1 text-start font-medium">{t("idDocument")}</th>
              <th className="py-1 text-end font-medium">{t("share")}</th>
            </tr>
          </thead>
          <tbody>
            {s.owners.map((o) => (
              <tr key={o.party_id} className="border-b border-neutral-200">
                <td className="py-1.5 font-semibold">{o.full_name}</td>
                <td className="py-1.5">{o.mother_name ?? "—"}</td>
                <td className="py-1.5 font-mono text-[10px]">
                  {o.id_number
                    ? `${o.id_type ? `${to(`id_${o.id_type}`)} · ` : ""}${o.id_number}`
                    : "—"}
                </td>
                <td className="py-1.5 text-end">
                  {o.share_pct != null && Number(o.share_pct) < 100 ? `${Number(o.share_pct)}%` : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="relative mt-4 grid grid-cols-[1fr_1.15fr] gap-6">
        <dl className="grid grid-cols-[auto_1fr] content-start gap-x-4 gap-y-1.5">
          {facts.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-neutral-500">{k}</dt>
              <dd className={k === "PUN" ? "font-mono text-[13px] font-semibold" : "font-medium"}>
                {v}
              </dd>
            </div>
          ))}
          <dt className="text-neutral-500">{t("centroid")}</dt>
          <dd className="font-mono text-[10px]">
            {s.centroid[1].toFixed(6)}, {s.centroid[0].toFixed(6)}
          </dd>
        </dl>
        <div>
          <ParcelMapSvg
            geom={s.geom}
            adjacent={s.adjacent}
            labels={{ north: t("north"), metres: "m" }}
          />
          <p className="mt-1 text-[9px] text-neutral-500">{t("mapNote")}</p>
        </div>
      </section>

      <section className="relative mt-4 grid grid-cols-2 gap-6">
        <div>
          <p className="text-[10px] font-semibold text-neutral-500">
            {t("boundaries")}
          </p>
          <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
            {(["north", "east", "south", "west"] as const).map((k) => (
              <div key={k} className="contents">
                <dt className="text-neutral-500">{t(`sides.${k}`)}</dt>
                <dd>{s.neighbours[k] || "—"}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div>
          <p className="text-[10px] font-semibold text-neutral-500">
            {t("corners")}
          </p>
          <ol className="mt-1 grid grid-cols-2 gap-x-3 font-mono text-[9px]">
            {vertices.slice(0, 8).map((c, i) => (
              <li key={i}>
                {i + 1}. {c[1]!.toFixed(6)}, {c[0]!.toFixed(6)}
              </li>
            ))}
          </ol>
        </div>
      </section>

      <footer className="relative mt-auto flex items-end justify-between gap-6 border-t border-neutral-300 pt-4">
        <div className="text-[10px]">
          <p className="text-neutral-500">{t("issuedOn")}</p>
          <p className="font-medium">
            {format.dateTime(new Date(doc.issued_at), { dateStyle: "long" })}
          </p>
          <p className="mt-3 text-neutral-500">{t("registrar")}</p>
          <p className="font-medium">{capName(s.registrar) ?? "—"}</p>
          <p className="mt-0.5 whitespace-nowrap font-mono text-[9px] text-(--cert)">
            {t("eSigned")} · {doc.verify_code.slice(0, 4)}-{doc.verify_code.slice(4, 8)}-
            {doc.verify_code.slice(8)}
          </p>
          {capName(servedBy) && (
            <>
              <p className="mt-3 text-neutral-500">{t("servedBy")}</p>
              <p className="font-medium">{capName(servedBy)}</p>
            </>
          )}
        </div>
        {(marks.signature || marks.stamp) && (
          <SignBlock
            signature={marks.signature}
            stamp={marks.stamp}
            labels={{ signature: tm("signature"), stamp: tm("stamp") }}
          />
        )}
        <div className="flex items-end gap-3">
          <div className="max-w-[48mm] space-y-1 text-end text-[9px] text-neutral-600">
            <p className="font-medium text-neutral-800">{t("yearNote")}</p>
            <p>{t("verifyHint")}</p>
          </div>
          <div className="size-[30mm] shrink-0" dangerouslySetInnerHTML={{ __html: qr }} />
        </div>
      </footer>
      <PageNumber text={t("pageOf", { page: 1, total: 2 })} />
    </CertificatePage>

    {/* Page 2: the year's tax, with room for every bill and receipt. Named after page 1, so the sheets stay together. */}
    <CertificatePage code={`2${doc.verify_code}${doc.serial}`} design={design} mark={mark}>
      <header className="relative grid grid-cols-[1fr_auto_1fr] items-center gap-4 border-b border-neutral-300 pb-4">
        {/* eslint-disable-next-line @next/next/no-img-element -- print, static asset */}
        <img src="/brand/banadir-emblem-256.png" alt="" className="size-14 object-contain" />
        <div className="text-center">
          <p className="text-[11px]">{design.title_so ?? t("certificateTitleSo")}</p>
          <h2 className="text-[20px] font-semibold leading-tight tracking-tight">{t("taxPage", { year })}</h2>
        </div>
        <div className="text-end">
          <p className="text-[9px] text-neutral-500">{t("serial")}</p>
          <p className="font-mono text-[11px] font-semibold">{doc.serial}</p>
        </div>
      </header>
      <dl className="relative mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
        <dt className="text-neutral-500">PUN</dt>
        <dd className="font-mono text-[13px] font-semibold">{s.pun}</dd>
        <dt className="text-neutral-500">{t("owners")}</dt>
        <dd className="font-semibold">{s.owners.map((o) => o.full_name).join(" / ") || "—"}</dd>
      </dl>
      <section className="relative mt-5 grid gap-6">
        <div className="relative rounded-md border border-neutral-300 p-4">
          <p className="text-[12px] font-semibold text-neutral-500">
            {t("taxPaid", { year })}
          </p>
          {bills.length === 0 ? (
            <p className="mt-1 text-neutral-500">{t("noBills")}</p>
          ) : (
            <table className="mt-1 w-full border-collapse text-[11.5px]">
              <thead>
                <tr className="border-b border-neutral-300 text-[10px] text-neutral-500">
                  <th className="py-1.5 text-start font-medium">{t("bill")}</th>
                  <th className="py-1.5 text-end font-medium">{t("charged")}</th>
                  <th className="py-1.5 text-end font-medium">{t("paidCol")}</th>
                  <th className="py-1.5 text-end font-medium">{t("balanceCol")}</th>
                </tr>
              </thead>
              <tbody>
                {bills.map((b) => (
                  <tr key={b.number} className="border-b border-neutral-200">
                    <td className="py-1.5">
                      <span className="font-mono">{b.number}</span>{" "}
                      <span className="text-neutral-500">
                        {lang === "so" ? b.fee_so : b.fee_en}
                      </span>
                    </td>
                    <td className="py-1.5 text-end tabular-nums">{usd(b.total)}</td>
                    <td className="py-1.5 text-end tabular-nums">{usd(b.paid)}</td>
                    <td className="py-1.5 text-end font-semibold tabular-nums">{usd(b.balance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {(s.receipts ?? []).length > 0 && (
            <div className="mt-4">
              <p className="text-[10px] font-medium text-neutral-500">{t("receipts")}</p>
              <ul className="mt-1 grid grid-cols-2 gap-x-6 text-[10.5px]">
                {s.receipts!.map((r) => (
                  <li key={r.receipt_no} className="flex justify-between gap-3 border-b border-neutral-200 py-1">
                    <span className="font-mono">{r.receipt_no}</span>
                    <span>{format.dateTime(new Date(r.at), { dateStyle: "medium" })}</span>
                    <span className="tabular-nums">{usd(r.amount)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {bills.length > 0 && (
            <p
              className={`absolute -top-2.5 end-3 rotate-[-4deg] rounded border-2 bg-white px-2 py-1.5 text-[10px] font-bold ${
 s.paid_in_full
 ? "border-[#15803d] text-[#15803d]"
 :"border-[#b91c1c] text-[#b91c1c]"
 }`}
            >
              {s.paid_in_full ? t("paidInFull") : t("balanceDue")}
            </p>
          )}
        </div>
        <div className="rounded-md border border-neutral-300 p-4">
          <p className="text-[12px] font-semibold text-neutral-500">
            {t("valuation")}
          </p>
          {val ? (
            <dl className="mt-1 grid grid-cols-[auto_1fr] max-w-[110mm] gap-x-6 gap-y-1.5 text-[11.5px]">
              {val.type && (
                <>
                  <dt className="text-neutral-500">{t("propertyType")}</dt>
                  <dd className="font-medium">{lang === "so" ? val.type_so : val.type_en}</dd>
                </>
              )}
              {val.floors != null && (
                <>
                  <dt className="text-neutral-500">{t("floors")}</dt>
                  <dd>{val.floors}</dd>
                </>
              )}
              <dt className="text-neutral-500">{t("taxableArea")}</dt>
              <dd className="tabular-nums">
                {val.area_m2 != null
                  ? `${format.number(Number(val.area_m2), { maximumFractionDigits: 2 })} m²`
                  : "—"}
              </dd>
              {val.rate_m2 != null && (
                <>
                  <dt className="text-neutral-500">{t("rate")}</dt>
                  <dd className="tabular-nums">
                    {t("perM2", {
                      amount: format.number(Number(val.rate_m2), { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 4 }),
                    })}
                  </dd>
                </>
              )}
              {Number(val.upper_storeys ?? 0) > 0 && (
                <>
                  <dt className="text-neutral-500">{t("upperStoreys", { count: Number(val.upper_storeys) })}</dt>
                  <dd className="tabular-nums">{usd(Number(val.upper_storeys_amount ?? 0))}</dd>
                </>
              )}
              <dt className="border-t border-neutral-300 pt-1.5 font-semibold">{t("yearlyTax")}</dt>
              <dd className="border-t border-neutral-300 pt-1.5 font-semibold tabular-nums">
                {usd(val.tax)}
              </dd>
            </dl>
          ) : (
            <p className="mt-1 text-neutral-500">—</p>
          )}
        </div>
      </section>

      <footer className="relative mt-auto flex items-end justify-between gap-6 border-t border-neutral-300 pt-4">
        <p className="max-w-[120mm] text-[10px] text-neutral-600">{t("verifyHint")}</p>
        <div className="size-[24mm] shrink-0" dangerouslySetInnerHTML={{ __html: qr }} />
      </footer>
      <PageNumber text={t("pageOf", { page: 2, total: 2 })} />
    </CertificatePage>
    </div>
  );
}

function PageNumber({ text }: { text: string }) {
  return <p className="pointer-events-none absolute end-[16mm] top-[8mm] text-[8.5px] leading-tight text-neutral-600">{text}</p>;
}

/** One A4 page of the certificate: the frame, the seals and the watermark behind its content. */
function CertificatePage({
  code,
  design,
  mark,
  first = false,
  children,
}: {
  /** Decides where the seals go. */
  code: string;
  design: CertificateDesign;
  mark: string;
  /** The next page starts on a new sheet. */
  first?: boolean;
  children: React.ReactNode;
}) {
  return (
    <article
      className={`relative flex h-[297mm] w-[210mm] flex-col overflow-hidden bg-white p-[14mm] text-[11.5px] text-[#0b1a3a] print:shadow-none ${first ? "break-after-page" : ""}`}
      style={{ "--cert": design.accent } as React.CSSProperties}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-[6mm] border-[3px] border-double border-(--cert)/60"
      />
      {/* Security seals: small grey copies of the city seal, placed and turned differently on every certificate. */}
      {design.seals && sealsFor(code).map((seal, i) => (
        // eslint-disable-next-line @next/next/no-img-element -- print, static asset
        <img
          key={i}
          src="/brand/security-seal.jpg"
          alt=""
          aria-hidden
          className="pointer-events-none absolute object-contain mix-blend-multiply grayscale"
          style={{
            left: `${seal.x}mm`,
            top: `${seal.y}mm`,
            width: `${seal.size}mm`,
            height: `${seal.size}mm`,
            opacity: seal.opacity,
            transform: `translate(-50%, -50%) rotate(${seal.rotate}deg)`,
          }}
        />
      ))}
      {/* Security watermark: the owner and bill details tiled diagonally over the whole page, behind the content. */}
      {design.watermark && (
        <div aria-hidden className="pointer-events-none absolute inset-0 select-none overflow-hidden">
          <div className="-rotate-30 absolute left-1/2 top-1/2 flex w-[200%] -translate-x-1/2 -translate-y-1/2 flex-col gap-[7mm]">
            {Array.from({ length: 44 }, (_, i) => (
              <p
                key={i}
                className={`whitespace-pre text-[12px] font-semibold leading-none text-(--cert)/[0.11] ${i % 2 ? "-ms-[40mm]" : ""}`}
              >
                {Array.from({ length: 5 }, () => mark).join("     ✦     ")}
              </p>
            ))}
          </div>
        </div>
      )}
      {children}
      {design.note && (
        <p className="pointer-events-none absolute inset-x-[16mm] bottom-[7.5mm] text-center text-[8.5px] leading-tight text-neutral-600">{design.note}</p>
      )}
    </article>
  );
}
