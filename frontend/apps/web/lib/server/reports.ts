import "server-only";
import type { PermissionKey } from "@dhulka/core/permissions";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { unwrap } from "./action";

export interface Kpis {
  applications?: { open: number; submitted_month: number; by_status: Record<string, number> };
  parcels?: { registered: number; registered_month: number; disputed: number; area_ha: number };
  finance?: {
    collected_month: number;
    collected_year: number;
    outstanding: number;
    overdue: number;
    billed_year: number;
    paid_year: number;
    trend: { month: string; amount: number }[];
  };
  tasks: Record<
    "surveys" | "transfers" | "permits" | "changes" | "disputes" | "campaigns" | "messages_failed",
    number
  >;
}

/** One job's waiting work on the dashboard ("My work"). */
export interface WorkPanel {
  panel: "surveyor" | "surveys" | "registration" | "cashier" | "collections" | "billing" | "valuation" | "legal" | "accounting" | "printing" | "admin";
  month_open?: boolean;
  items: { key: string; n: number; amount?: number }[];
}

/** The panels of the jobs the signed-in user does (by their powers), with what waits for them. */
export async function dashboardWork(): Promise<WorkPanel[]> {
  const supabase = await createClient();
  return (unwrap(await supabase.rpc("dashboard_work"), "dashboard work") ?? []) as WorkPanel[];
}

export async function dashboardKpis(): Promise<Kpis> {
  const supabase = await createClient();
  return unwrap(await supabase.rpc("dashboard_kpis"), "dashboard") as Kpis;
}

/** Pair of figures: this period and the one before. */
export interface PeriodPair {
  cur: number;
  prev: number;
}
export interface DashboardPeriod {
  days: number;
  from: string;
  to: string;
  prev_from: string;
  prev_to: string;
  applications?: PeriodPair;
  weekday?: number[];
  recent?: {
    id: string;
    number: string;
    status: string;
    created_at: string;
    district_en: string | null;
    district_so: string | null;
    owners: string | null;
  }[];
  registered?: PeriodPair & { total: number };
  owners?: PeriodPair & { total: number };
  collected?: PeriodPair;
  billed?: PeriodPair & { paid_cur: number; outstanding: number };
  series?: { day: string; collected: number; billed: number }[];
  by_fee?: { code: string; name_en: string; name_so: string; amount: number }[];
  districts?: { name_en: string; name_so: string; amount: number }[];
}

/** The dashboard's figures for the last `days` days next to the same length before. */
export async function dashboardPeriod(days: number): Promise<DashboardPeriod> {
  const supabase = await createClient();
  return unwrap(
    await supabase.rpc("dashboard_period", { p_days: days }),
    "dashboard period",
  ) as DashboardPeriod;
}

export const REPORTS = [
  "revenue",
  "billing",
  "invoices",
  "payments",
  "paymentTypes",
  "certificates",
  "parcels",
  "owners",
  "locations",
  "arrears",
  "collection",
  "income",
  "registrations",
  "cashiers",
  "collections",
  "collectionsCashier",
  "shortages",
  "unreconciled",
  "transfers",
  "demolished",
  "surveyZones",
  "zoneStatement",
  "certificateStatus",
  "staffActivity",
  "messages",
  "ownerStatement",
  "parcelStatement",
  "parcelCard",
  "cards",
] as const;
export type ReportName = (typeof REPORTS)[number];

export interface ReportArgs {
  from: string;
  to: string;
  district?: string | null;
  /** Narrow to one section, sector or neighbourhood (reports in AREA_REPORTS). */
  section?: string | null;
  sector?: string | null;
  neighbourhood?: string | null;
  /** Payments only: way of paying and fee type code. */
  method?: PaymentMethodFilter | null;
  feeType?: string | null;
  /** Parcels only: all, registered or partial (not yet registered). */
  kind?: ParcelKind;
  /** Collections reports: group by day, week (Mon–Sun) or month; count verified payments only or everything recorded. */
  by?: CollectionBy;
  basis?: CollectionBasis;
  /** Money reports (POS_REPORTS): one point of sale. */
  pos?: string | null;
  /** Revenue: the payments' check status and the bills' status; summary (month × fee) or one line per payment. */
  checkStatus?: CheckStatus | null;
  billStatus?: BillStatus | null;
  view?: RevenueView;
  /** The old-LRMIS parameters (0356): see `ReportFilters`. */
  filters?: ReportFilters;
}

/** Bills: still to pay or paid. Zones: still open or cleared. */
export const BILL_STATES = ["pending", "paid"] as const;
export const ZONE_STATES = ["pending", "cleared"] as const;
/** Parcel Registrations: approved (verified or registered) or not yet. */
export const APPROVALS = ["approved", "not_approved"] as const;
/** Parcel Registrations: registered in the period, partial (saved, not registered), or created in the period. */
export const REG_TYPES = ["registered", "partial", "created"] as const;
/** Card applications: the print fee still owed, waiting to be printed, printed, or cancelled. */
export const CARD_STATES = ["pending_payment", "pending_print", "printed", "cancelled"] as const;
/** Card applications: a first card (land registration) or a new card in place of an old one. */
export const CARD_REASONS = ["land_registration", "replacement"] as const;
/** Certificates: printed and valid, cancelled, or a reprint of an earlier one. */
export const CERT_STATES = ["success", "unsuccessful", "reprint"] as const;

/** The parameters of the old LRMIS reports, read from the address (each one only for the reports that use it). */
export interface ReportFilters {
  state?: string | null;
  approval?: (typeof APPROVALS)[number] | null;
  regType?: (typeof REG_TYPES)[number] | null;
  reason?: (typeof CARD_REASONS)[number] | null;
  /** One owner (Land Owner Statement). */
  owner?: string | null;
  /** One land by PUN (Parcel Statement, Certificates). */
  pun?: string | null;
  /** One land by account number (Parcel Card). */
  account?: string | null;
  /** One certificate serial number. */
  serial?: string | null;
}

const oneOf = <T extends string>(list: readonly T[], v: string | undefined): T | null =>
  (list as readonly string[]).includes(v ?? "") ? (v as T) : null;
const typed = (v: string | undefined) => {
  const x = (v ?? "").trim();
  return x && x.length <= 60 && /^[\p{L}\p{N} ._\-/+]+$/u.test(x) ? x : null;
};

/** The report's own parameters from the address; anything unknown is dropped. */
export function reportFilters(report: ReportName, sp: Record<string, string | undefined>): ReportFilters {
  const states: Partial<Record<ReportName, readonly string[]>> = {
    invoices: BILL_STATES,
    surveyZones: ZONE_STATES,
    cards: CARD_STATES,
    certificates: CERT_STATES,
  };
  return {
    state: states[report] ? oneOf(states[report]!, sp.state) : null,
    approval: report === "parcels" ? oneOf(APPROVALS, sp.approval) : null,
    regType: report === "parcels" ? oneOf(REG_TYPES, sp.type) : null,
    reason: report === "cards" ? oneOf(CARD_REASONS, sp.reason) : null,
    owner: report === "ownerStatement" && UUID.test(sp.owner ?? "") ? sp.owner! : null,
    pun: report === "parcelStatement" || report === "certificates" ? typed(sp.pun) : null,
    account: report === "parcelCard" ? typed(sp.account) : null,
    serial: report === "certificates" ? typed(sp.serial) : null,
  };
}

/** The address fields of the filters above (for links and the export files). */
export function filterParams(f: ReportFilters): Record<string, string> {
  const out: Record<string, string> = {};
  if (f.state) out.state = f.state;
  if (f.approval) out.approval = f.approval;
  if (f.regType) out.type = f.regType;
  if (f.reason) out.reason = f.reason;
  if (f.owner) out.owner = f.owner;
  if (f.pun) out.pun = f.pun;
  if (f.account) out.account = f.account;
  if (f.serial) out.serial = f.serial;
  return out;
}

/** Reports about one owner or one land: they need that one record before they can run. */
export const SINGLE_REPORTS: readonly ReportName[] = ["ownerStatement", "parcelStatement", "parcelCard"];

/** Reports that can be narrowed to one point of sale. */
export const POS_REPORTS: readonly ReportName[] = [
  "payments",
  "collections",
  "collectionsCashier",
  "unreconciled",
];

/** Collections: by period, or one line per branch (point of sale) with invoiced vs collected (old LRMIS). */
export const COLLECTION_BY = ["day", "week", "month", "branch"] as const;
export type CollectionBy = (typeof COLLECTION_BY)[number];
export const COLLECTION_BASIS = ["verified", "all"] as const;
export type CollectionBasis = (typeof COLLECTION_BASIS)[number];
/** Reports that count verified payments by default (or all recorded ones). */
export const BASIS_REPORTS: readonly ReportName[] = [
  "collections",
  "collectionsCashier",
  "paymentTypes",
];
/** Reports that carry the verification and approval facts and the previous-period comparison. */
export const FINANCE_REPORTS: readonly ReportName[] = [
  "collections",
  "collectionsCashier",
  "paymentTypes",
  "shortages",
  "unreconciled",
];

export const collectionBy = (v: string | undefined): CollectionBy =>
  (COLLECTION_BY as readonly string[]).includes(v ?? "") ? (v as CollectionBy) : "day";
export const collectionBasis = (v: string | undefined): CollectionBasis =>
  v === "all" ? "all" : "verified";

/** Revenue report filters: a payment's check state, a bill's state, and summary or detail. */
export const CHECK_STATUSES = ["verified", "reconciled", "pending", "disputed"] as const;
export type CheckStatus = (typeof CHECK_STATUSES)[number];
export const BILL_STATUSES = ["paid", "partially_paid", "issued"] as const;
export type BillStatus = (typeof BILL_STATUSES)[number];
export const REVENUE_VIEWS = ["summary", "detail"] as const;
export type RevenueView = (typeof REVENUE_VIEWS)[number];
export const checkStatus = (v: string | undefined): CheckStatus | null =>
  (CHECK_STATUSES as readonly string[]).includes(v ?? "") ? (v as CheckStatus) : null;
export const billStatus = (v: string | undefined): BillStatus | null =>
  (BILL_STATUSES as readonly string[]).includes(v ?? "") ? (v as BillStatus) : null;
export const revenueView = (v: string | undefined): RevenueView =>
  v === "detail" ? "detail" : "summary";

/** Ways of paying the Payments report filters by; mobile money is any wallet; "other" is cheques and the rest. Card is Visa / Mastercard. */
export const PAYMENT_METHODS = [
  "cash",
  "evc_plus",
  "edahab",
  "zaad",
  "mobile_money",
  "bank_transfer",
  "card",
  "other",
] as const;
export type PaymentMethodFilter = (typeof PAYMENT_METHODS)[number];

export function paymentMethod(v: string | undefined): PaymentMethodFilter | null {
  return (PAYMENT_METHODS as readonly string[]).includes(v ?? "")
    ? (v as PaymentMethodFilter)
    : null;
}

/** A fee type code from ?fee= (letters, digits and underscores). */
export function feeTypeCode(v: string | undefined) {
  return v && /^[a-z0-9_]{1,40}$/.test(v) ? v : null;
}

export const PARCEL_KINDS = ["all", "registered", "partial"] as const;
export type ParcelKind = (typeof PARCEL_KINDS)[number];

/** Reports that list what exists now rather than what happened in a period. */
export const SNAPSHOT_REPORTS: readonly ReportName[] = [
  "arrears",
  "owners",
  "locations",
  "surveyZones",
  "certificateStatus",
  "parcelStatement",
  "parcelCard",
];
/** Reports that take a district filter. */
export const DISTRICT_REPORTS: readonly ReportName[] = [
  "revenue",
  "billing",
  "income",
  "arrears",
  "collection",
  "registrations",
  "invoices",
  "payments",
  "paymentTypes",
  "certificates",
  "parcels",
  "owners",
  "locations",
  "collections",
  "collectionsCashier",
  "shortages",
  "unreconciled",
  "transfers",
  "demolished",
  "surveyZones",
  "zoneStatement",
  "certificateStatus",
  "staffActivity",
  "messages",
  "cards",
];
/** Reports that also take a section, sector and neighbourhood filter. */
export const AREA_REPORTS: readonly ReportName[] = DISTRICT_REPORTS.filter(
  (r) => !["income", "shortages", "staffActivity", "messages"].includes(r),
);
/** The power that opens each report (0324): shown as extra powers on the Reports row. */
export const REPORT_POWER: Record<ReportName, PermissionKey> = {
  revenue: "reports.revenue",
  billing: "reports.billing",
  invoices: "reports.invoices",
  payments: "reports.payments",
  paymentTypes: "reports.payment_types",
  certificates: "reports.certificates",
  parcels: "reports.parcels",
  owners: "reports.owners",
  locations: "reports.locations",
  arrears: "reports.arrears",
  collection: "reports.collection",
  income: "reports.income",
  registrations: "reports.registrations",
  cashiers: "reports.cashiers",
  collections: "reports.collections",
  collectionsCashier: "reports.collections_cashier",
  shortages: "reports.shortages",
  unreconciled: "reports.unreconciled",
  transfers: "reports.transfers",
  demolished: "reports.demolished",
  surveyZones: "reports.survey_zones",
  zoneStatement: "reports.parcels",
  certificateStatus: "reports.certificate_status",
  staffActivity: "reports.staff_activity",
  messages: "reports.messages",
  ownerStatement: "reports.owners",
  parcelStatement: "reports.parcels",
  parcelCard: "reports.parcels",
  cards: "reports.certificate_status",
};

/**
 * Reports in the order the page shows them, like the old LRMIS: its ten reports first, then the others (owner,
 * 2026-12-12).
 */
export const REPORT_GROUPS: {
  key: "main" | "more";
  reports: ReportName[];
}[] = [
  {
    key: "main",
    reports: [
      "payments",
      "invoices",
      "collections",
      "ownerStatement",
      "parcelStatement",
      "parcels",
      "parcelCard",
      "zoneStatement",
      "cards",
      "certificates",
    ],
  },
  {
    key: "more",
    reports: [
      "revenue",
      "billing",
      "paymentTypes",
      "collectionsCashier",
      "shortages",
      "unreconciled",
      "arrears",
      "collection",
      "income",
      "cashiers",
      "registrations",
      "owners",
      "locations",
      "surveyZones",
      "demolished",
      "transfers",
      "certificateStatus",
      "staffActivity",
      "messages",
    ],
  },
];

/** Reports about the same things, offered as next steps from each report (filters carry over). */
export const RELATED_REPORTS: Record<ReportName, ReportName[]> = {
  revenue: ["collections", "paymentTypes", "payments", "billing", "income"],
  billing: ["invoices", "collection", "arrears"],
  invoices: ["payments", "billing", "arrears"],
  payments: ["paymentTypes", "invoices", "revenue", "cashiers"],
  paymentTypes: ["collections", "collectionsCashier", "payments", "revenue"],
  arrears: ["invoices", "collection"],
  collection: ["billing", "invoices", "arrears"],
  income: ["revenue", "payments"],
  cashiers: ["collectionsCashier", "shortages", "payments"],
  collections: ["collectionsCashier", "paymentTypes", "unreconciled", "billing"],
  collectionsCashier: ["shortages", "collections", "unreconciled", "cashiers"],
  shortages: ["collectionsCashier", "unreconciled", "cashiers"],
  unreconciled: ["shortages", "collectionsCashier", "payments"],
  parcels: ["owners", "locations", "certificateStatus", "invoices"],
  owners: ["parcels", "certificates", "transfers"],
  locations: ["parcels", "surveyZones", "owners"],
  registrations: ["parcels", "surveyZones", "certificates"],
  certificates: ["certificateStatus", "parcels", "owners"],
  transfers: ["owners", "certificates", "parcels"],
  demolished: ["parcels", "invoices"],
  surveyZones: ["locations", "registrations", "staffActivity"],
  zoneStatement: ["parcels", "invoices", "arrears"],
  certificateStatus: ["certificates", "arrears", "invoices"],
  staffActivity: ["cashiers", "surveyZones", "certificates"],
  messages: ["certificates", "payments"],
  ownerStatement: ["parcelStatement", "parcelCard", "owners"],
  parcelStatement: ["parcelCard", "ownerStatement", "invoices"],
  parcelCard: ["parcelStatement", "ownerStatement", "certificates"],
  cards: ["certificates", "certificateStatus"],
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** District, section, sector and neighbourhood from ?district=&section=&sector=&nbhd= (ids only). */
export function reportArea(sp: Record<string, string | undefined>) {
  const id = (v: string | undefined) => (v && UUID.test(v) ? v : null);
  return {
    district: id(sp.district),
    section: id(sp.section),
    sector: id(sp.sector),
    neighbourhood: id(sp.nbhd),
  };
}

/** Runs one report RPC and applies the report's own parameters. The functions check `reports.view` and district access themselves. */
export async function runReport(name: ReportName, args: ReportArgs, client?: SupabaseClient) {
  return refineRows(name, (await runReportRaw(name, args, client)) as unknown[], args) as Awaited<ReturnType<typeof runReportRaw>>;
}

/** The old-LRMIS parameters that narrow a report's lines (status, approval, type, reason, PUN, serial number). */
function refineRows(name: ReportName, rows: unknown[], args: ReportArgs): unknown[] {
  const f = args.filters ?? {};
  switch (name) {
    case "invoices":
      return f.state
        ? (rows as InvoiceRow[]).filter((r) => (f.state === "paid" ? r.status === "paid" : r.status === "issued" || r.status === "partially_paid"))
        : rows;
    case "surveyZones":
      return f.state ? (rows as SurveyZoneRow[]).filter((r) => (f.state === "cleared") === (r.status === "done")) : rows;
    case "cards":
      return (rows as DocumentRow[]).filter((r) => {
        if (f.state && cardState(r) !== f.state) return false;
        if (f.reason && (f.reason === "replacement") !== r.reprint) return false;
        return true;
      });
    case "certificates":
      return (rows as DocumentRow[]).filter((r) => {
        if (f.state && certState(r) !== f.state) return false;
        if (f.pun && !(r.pun ?? "").toUpperCase().includes(f.pun.toUpperCase())) return false;
        if (f.serial && !r.serial.toUpperCase().includes(f.serial.toUpperCase())) return false;
        return true;
      });
    default:
      return rows;
  }
}

/** A card's state: cancelled, print fee still owed, waiting to be printed, or printed. */
export function cardState(r: DocumentRow): (typeof CARD_STATES)[number] {
  if (r.status === "cancelled") return "cancelled";
  if (Number(r.fee_due) > 0) return "pending_payment";
  return r.print_count > 0 ? "printed" : "pending_print";
}
/** A certificate's state: cancelled (unsuccessful), a reprint, or printed and valid (success). */
export function certState(r: DocumentRow): (typeof CERT_STATES)[number] {
  if (r.status === "cancelled") return "unsuccessful";
  return r.reprint ? "reprint" : "success";
}

async function runReportRaw(name: ReportName, args: ReportArgs, client?: SupabaseClient) {
  const supabase = client ?? (await createClient());
  const d = args.district || null;
  const area = {
    p_section: args.section || null,
    p_sector: args.sector || null,
    p_neighbourhood: args.neighbourhood || null,
  };
  switch (name) {
    case "revenue": {
      const status = {
        p_check_status: args.checkStatus ?? null,
        p_bill_status: args.billStatus ?? null,
      };
      if (args.view === "detail")
        return unwrap(
          await supabase.rpc("report_revenue_detail", {
            p_from: args.from,
            p_to: args.to,
            p_district: d,
            ...area,
            ...status,
          }),
          "report",
        ) as RevenueDetailRow[];
      return unwrap(
        await supabase.rpc("report_revenue", {
          p_from: args.from,
          p_to: args.to,
          p_district: d,
          ...area,
          ...status,
        }),
        "report",
      ) as RevenueRow[];
    }
    case "arrears":
      return unwrap(
        await supabase.rpc("report_arrears", { p_district: d, ...area }),
        "report",
      ) as ArrearsRow[];
    case "collection":
      return unwrap(
        await supabase.rpc("report_collection", {
          p_from: args.from,
          p_to: args.to,
          p_district: d,
          ...area,
        }),
        "report",
      ) as CollectionRow[];
    case "registrations":
      return unwrap(
        await supabase.rpc("report_registrations", {
          p_from: args.from,
          p_to: args.to,
          p_district: d,
          ...area,
        }),
        "report",
      ) as RegistrationRow[];
    case "income":
      return unwrap(
        await supabase.rpc("report_income_expense", {
          p_from: args.from,
          p_to: args.to,
          p_district: d,
        }),
        "report",
      ) as IncomeRow[];
    case "cashiers":
      return unwrap(
        await supabase.rpc("report_cashiers", { p_from: args.from, p_to: args.to }),
        "report",
      ) as CashierRow[];
    case "billing":
      return unwrap(
        await supabase.rpc("report_billing", {
          p_from: args.from,
          p_to: args.to,
          p_district: d,
          ...area,
        }),
        "report",
      ) as BillingRow[];
    case "invoices":
      return unwrap(
        await supabase.rpc("report_invoices", {
          p_from: args.from,
          p_to: args.to,
          p_district: d,
          ...area,
        }),
        "report",
      ) as InvoiceRow[];
    case "payments":
      return unwrap(
        await supabase.rpc("report_payments", {
          p_from: args.from,
          p_to: args.to,
          p_district: d,
          ...area,
          p_method: args.method ?? null,
          p_fee_type: args.feeType ?? null,
          p_pos: args.pos ?? null,
        }),
        "report",
      ) as PaymentRow[];
    case "paymentTypes":
      return unwrap(
        await supabase.rpc("report_payment_types", {
          p_from: args.from,
          p_to: args.to,
          p_district: d,
          ...area,
          p_basis: args.basis ?? "verified",
        }),
        "report",
      ) as PaymentTypeRow[];
    case "collections":
      if (args.by === "branch")
        return unwrap(
          await supabase.rpc("report_collections_branch", {
            p_from: args.from,
            p_to: args.to,
            p_basis: args.basis ?? "verified",
            p_district: d,
            ...area,
            p_pos: args.pos ?? null,
          }),
          "report",
        ) as CollectionsBranchRow[];
      return unwrap(
        await supabase.rpc("report_collections", {
          p_from: args.from,
          p_to: args.to,
          p_by: args.by ?? "day",
          p_basis: args.basis ?? "verified",
          p_district: d,
          ...area,
          p_pos: args.pos ?? null,
        }),
        "report",
      ) as CollectionsRow[];
    case "collectionsCashier":
      return unwrap(
        await supabase.rpc("report_collections_cashier", {
          p_from: args.from,
          p_to: args.to,
          p_basis: args.basis ?? "verified",
          p_district: d,
          ...area,
          p_pos: args.pos ?? null,
        }),
        "report",
      ) as CollectionsCashierRow[];
    case "shortages":
      return unwrap(
        await supabase.rpc("report_cashier_shortages", {
          p_from: args.from,
          p_to: args.to,
          p_district: d,
        }),
        "report",
      ) as ShortageRow[];
    case "unreconciled":
      return unwrap(
        await supabase.rpc("report_unreconciled", {
          p_from: args.from,
          p_to: args.to,
          p_district: d,
          ...area,
          p_pos: args.pos ?? null,
        }),
        "report",
      ) as UnreconciledRow[];
    case "certificates":
    case "cards":
      return unwrap(
        await supabase.rpc("report_documents", {
          p_type: name === "cards" ? "id_card" : "certificate",
          p_from: args.from,
          p_to: args.to,
          p_district: d,
          ...area,
        }),
        "report",
      ) as DocumentRow[];
    case "ownerStatement":
      if (!args.filters?.owner) return [] as StatementRow[];
      return unwrap(
        await supabase.rpc("report_owner_statement", { p_party: args.filters.owner, p_from: args.from, p_to: args.to }),
        "report",
      ) as StatementRow[];
    case "parcelStatement":
      if (!args.filters?.pun) return [] as StatementRow[];
      return unwrap(await supabase.rpc("report_parcel_statement", { p_pun: args.filters.pun }), "report") as StatementRow[];
    case "parcelCard":
      if (!args.filters?.account) return [] as ParcelCardRow[];
      return unwrap(await supabase.rpc("report_parcel_card", { p_account: args.filters.account }), "report") as ParcelCardRow[];
    case "parcels":
      // Parcel Registrations (old LRMIS): land registered, partial or created in the period (0356).
      return unwrap(
        await supabase.rpc("report_parcel_registrations", {
          p_from: args.from,
          p_to: args.to,
          p_district: d,
          ...area,
          p_type: args.filters?.regType ?? null,
          p_approval: args.filters?.approval ?? null,
        }),
        "report",
      ) as ParcelRow[];
    case "owners":
      return unwrap(
        await supabase.rpc("report_owners", { p_district: d, ...area }),
        "report",
      ) as OwnerRow[];
    case "locations":
      return unwrap(
        await supabase.rpc("report_locations", { p_district: d, ...area }),
        "report",
      ) as LocationRow[];
    case "transfers":
    case "demolished":
      return unwrap(
        await supabase.rpc(`report_${name}`, { p_from: args.from, p_to: args.to, p_district: d, ...area }),
        "report",
      ) as TransferRow[] | DemolishedRow[];
    case "zoneStatement":
      // One zone (neighbourhood) at a time, like the old LRMIS.
      if (!args.neighbourhood) return [] as ZoneStatementRow[];
      return unwrap(
        await supabase.rpc("report_zone_statement", { p_from: args.from, p_to: args.to, p_district: d, ...area }),
        "report",
      ) as ZoneStatementRow[];
    case "surveyZones":
      return unwrap(
        await supabase.rpc("report_survey_zones", { p_district: d, ...area }),
        "report",
      ) as SurveyZoneRow[];
    case "certificateStatus":
      return unwrap(
        await supabase.rpc("report_certificate_status", { p_district: d, ...area }),
        "report",
      ) as CertificateStatusRow[];
    case "staffActivity":
      return unwrap(
        await supabase.rpc("report_staff_activity", { p_from: args.from, p_to: args.to, p_district: d }),
        "report",
      ) as StaffActivityRow[];
    case "messages":
      return unwrap(
        await supabase.rpc("report_messages", { p_from: args.from, p_to: args.to, p_district: d }),
        "report",
      ) as MessageRow[];
  }
}

/** One line of a Land Owner or Parcel Statement: a bill (charged) or a payment (paid). */
export interface StatementRow {
  at: string;
  parcel_id: string;
  pun: string | null;
  kind: "bill" | "payment";
  number: string;
  detail_so: string;
  detail_en: string;
  charged: number;
  paid: number;
  doc_id: string;
}
export interface ParcelCardRow {
  parcel_id: string;
  pun: string | null;
  account_no: string | null;
  district_so: string;
  district_en: string;
  neighbourhood_so: string | null;
  neighbourhood_en: string | null;
  house_no: string | null;
  area_m2: number | null;
  land_use: string | null;
  property_type: string | null;
  status: string;
  registered_at: string | null;
  created_at: string;
  owners: string | null;
  phones: string | null;
  certificate: string | null;
  id_card: string | null;
  billed: number;
  paid: number;
  owing: number;
}
/** One certificate or ID card issued (Certificates, Card applications). */
export interface DocumentRow {
  document_id: string;
  parcel_id: string | null;
  serial: string;
  pun: string | null;
  account_no: string | null;
  owner: string | null;
  phone: string | null;
  district_so: string | null;
  district_en: string | null;
  neighbourhood_so: string | null;
  neighbourhood_en: string | null;
  issued_at: string;
  issued_by: string | null;
  print_count: number;
  printed_at: string | null;
  reprint: boolean;
  fee_due: number;
  status: string;
}

/** Owners to choose from for the Land Owner Statement (name, phone or ID number). */
export async function findOwners(q: string) {
  const supabase = await createClient();
  return unwrap(await supabase.rpc("report_find_owners", { p_q: q }), "report") as {
    party_id: string;
    full_name: string;
    phone: string | null;
    lands: number;
    district_so: string | null;
    district_en: string | null;
  }[];
}

export interface RevenueRow {
  month: string;
  fee_type: string;
  fee_name_so: string;
  fee_name_en: string;
  amount: number;
  payments: number;
}
export interface RevenueDetailRow {
  received_at: string;
  receipt_no: string;
  pun: string | null;
  payer: string | null;
  fee_type: string;
  fee_name_so: string;
  fee_name_en: string;
  invoice_number: string | null;
  bill_status: string | null;
  check_status: string;
  channel: string;
  amount: number;
}
export interface ArrearsRow {
  district_id: string;
  district_so: string;
  district_en: string;
  invoices: number;
  not_due: number;
  d1_30: number;
  d31_90: number;
  d91_180: number;
  d180: number;
  total: number;
}
export interface CollectionRow {
  district_id: string;
  district_so: string;
  district_en: string;
  invoices: number;
  billed: number;
  collected: number;
  credited: number;
  outstanding: number;
  rate: number;
}
export interface RegistrationRow {
  month: string;
  /** Land registered that month (an apartment building once). */
  registered: number;
  houses: number;
  buildings: number;
  flats: number;
  area_m2: number;
  /** Billed at registration (the first tax bills). */
  billed: number;
  /** Land saved that month and not registered yet. */
  waiting: number;
  /** All land registered by the end of the month. */
  registered_total: number;
}
export interface IncomeRow {
  month: string;
  income: number;
  expenses: number;
  cash_in: number;
  cash_out: number;
  net: number;
}
export interface BillingRow {
  month: string;
  district_id: string;
  district_so: string;
  district_en: string;
  fee_type: string;
  fee_name_so: string;
  fee_name_en: string;
  invoices: number;
  billed: number;
  collected: number;
  credited: number;
  outstanding: number;
}
export interface InvoiceRow {
  invoice_id: string;
  parcel_id: string | null;
  number: string;
  pun: string | null;
  district_so: string;
  district_en: string;
  fee_name_so: string;
  fee_name_en: string;
  period: string | null;
  issue_date: string;
  due_date: string;
  total: number;
  paid: number;
  balance: number;
  status: string;
  owner: string | null;
  owner_phone: string | null;
}
export interface PaymentRow {
  payment_id: string;
  parcel_id: string | null;
  receipt_no: string;
  received_at: string;
  pun: string | null;
  invoices: string | null;
  fee_types_so: string | null;
  fee_types_en: string | null;
  method: string;
  cashier: string | null;
  point_of_sale: string | null;
  payer: string | null;
  amount: number;
  status: string;
  payer_phone: string | null;
}
type ChannelAmounts = {
  cash: number;
  evc_plus: number;
  edahab: number;
  zaad: number;
  bank_transfer: number;
  card: number;
  other: number;
  total: number;
};
export interface PaymentTypeRow extends ChannelAmounts {
  fee_type: string;
  fee_name_so: string;
  fee_name_en: string;
  payments: number;
}
export interface CollectionsRow extends ChannelAmounts {
  period: string;
  period_end: string;
  payments: number;
}
export interface CollectionsCashierRow extends ChannelAmounts {
  cashier_id: string | null;
  cashier: string;
  payments: number;
  unchecked: number;
  days: number;
  reconciled_days: number;
  shortage: number;
  excess: number;
}
export interface ShortageRow {
  reconciliation_id: string;
  number: string;
  business_date: string;
  cashier_id: string;
  cashier: string | null;
  recorded: number;
  actual: number;
  cash: number;
  evc_plus: number;
  edahab: number;
  zaad: number;
  bank_transfer: number;
  card: number;
  other: number;
  difference: number;
  shortage: number;
  excess: number;
  status: string;
  prepared_by: string | null;
  approved_by: string | null;
  decided_at: string | null;
}
export interface UnreconciledRow {
  payment_id: string;
  parcel_id: string | null;
  receipt_no: string;
  received_at: string;
  cashier: string;
  channel: string;
  reference: string | null;
  pun: string | null;
  amount: number;
  verify_status: string;
  age_days: number;
  dispute_reason: string | null;
}

export interface CollectionsCompareRow {
  channel: string;
  current_amount: number;
  previous_amount: number;
  current_count: number;
  previous_count: number;
  previous_from: string;
  previous_to: string;
}
export interface CollectionsStatus {
  pending: { n: number; amount: number };
  verified: { n: number; amount: number };
  reconciled: { n: number; amount: number };
  disputed: { n: number; amount: number };
  approved: number;
  waiting: number;
  approvers: string;
  last_approved_at: string | null;
}

/** This period against the same number of days just before it, per way of paying. */
export async function collectionsCompare(args: ReportArgs, client?: SupabaseClient) {
  const supabase = client ?? (await createClient());
  const rows = unwrap(
    await supabase.rpc("report_collections_compare", {
      p_from: args.from,
      p_to: args.to,
      p_basis: args.basis ?? "verified",
      p_district: args.district || null,
      p_section: args.section || null,
      p_sector: args.sector || null,
      p_neighbourhood: args.neighbourhood || null,
      p_pos: args.pos || null,
    }),
    "compare",
  ) as CollectionsCompareRow[];
  return rows.map((r) => ({
    ...r,
    current_amount: Number(r.current_amount),
    previous_amount: Number(r.previous_amount),
    current_count: Number(r.current_count),
    previous_count: Number(r.previous_count),
  }));
}

/** How much of the period is verified, pending, disputed or reconciled, and the reconciliation approvals. */
export async function collectionsStatus(args: ReportArgs, client?: SupabaseClient) {
  const supabase = client ?? (await createClient());
  return unwrap(
    await supabase.rpc("report_collections_status", {
      p_from: args.from,
      p_to: args.to,
      p_district: args.district || null,
      p_section: args.section || null,
      p_sector: args.sector || null,
      p_neighbourhood: args.neighbourhood || null,
      p_pos: args.pos || null,
    }),
    "collections status",
  ) as CollectionsStatus;
}
export interface CertificateRow {
  document_id: string;
  parcel_id: string | null;
  serial: string;
  type: string;
  pun: string | null;
  owner: string | null;
  district_so: string | null;
  district_en: string | null;
  issued_at: string;
  issued_by: string | null;
  status: string;
}
export interface ParcelRow {
  parcel_id: string;
  pun: string | null;
  district_so: string;
  district_en: string;
  neighbourhood_so: string | null;
  neighbourhood_en: string | null;
  house_no: string | null;
  area_m2: number | null;
  land_use: string | null;
  grade_so: string | null;
  grade_en: string | null;
  status: string;
  provisional: boolean;
  owners: string | null;
  registered_at: string | null;
  created_at: string;
  /** Parcel Registrations only (0365). */
  account_no?: string | null;
  owner_phone?: string | null;
}
export interface LocationRow {
  level: "district" | "section" | "sector" | "neighbourhood";
  code: string;
  name_so: string;
  name_en: string;
  district_so: string;
  district_en: string;
  parcels: number;
  registered: number;
  partial: number;
  has_boundary: boolean;
}
export interface OwnerRow {
  party_id: string;
  parcel_id: string;
  owner: string;
  phone: string | null;
  id_type: string | null;
  id_number: string | null;
  role: string;
  share_pct: number | null;
  pun: string | null;
  district_so: string;
  district_en: string;
  neighbourhood_so: string | null;
  neighbourhood_en: string | null;
  area_m2: number | null;
  status: string;
}
export interface AccountRow {
  code: string;
  name_so: string;
  name_en: string;
  type: string;
  debit: number;
  credit: number;
  net: number;
}

/** Reports → "Less data": the period's key figures. */
export interface ReportSummary {
  land_registered: number;
  land_registered_new: number;
  land_partial: number;
  land_demolished: number;
  land_to_check: number;
  owners: number;
  owners_new: number;
  bills_issued: number;
  billed: number;
  bills_paid: number;
  outstanding: number;
  overdue: number;
  payments: number;
  collected: number;
  certificates: number;
  transfers: number;
  /** From the books (report_income_expense), for the same period and place. */
  income: number;
  expenses: number;
  cash_in: number;
  cash_out: number;
}

/** Reports → Payments, View = Summary: one line for every payment the report would list (not only 10,000). */
export interface PaymentsSummary {
  houses: number;
  payments: number;
  service_charge: number;
  tax: number;
  credit: number;
  total: number;
}

export async function paymentsSummary(args: ReportArgs): Promise<PaymentsSummary> {
  const supabase = await createClient();
  const rows = unwrap(
    await supabase.rpc("report_payments_summary", {
      p_from: args.from,
      p_to: args.to,
      p_district: args.district || null,
      p_section: args.section || null,
      p_sector: args.sector || null,
      p_neighbourhood: args.neighbourhood || null,
      p_method: args.method ?? null,
      p_fee_type: args.feeType ?? null,
      p_pos: args.pos ?? null,
    }),
    "report",
  ) as PaymentsSummary[];
  return rows[0] ?? { houses: 0, payments: 0, service_charge: 0, tax: 0, credit: 0, total: 0 };
}

/** Invoices, View = Summary: per receipt type (service charge / tax), over every bill the report would list. */
export interface InvoicesSummaryLine {
  kind: "service_charge" | "tax";
  bills: number;
  houses: number;
  invoiced: number;
  paid: number;
  outstanding: number;
}

export async function invoicesSummary(args: ReportArgs): Promise<InvoicesSummaryLine[]> {
  const supabase = await createClient();
  return unwrap(
    await supabase.rpc("report_invoices_summary", {
      p_from: args.from,
      p_to: args.to,
      p_district: args.district || null,
      p_section: args.section || null,
      p_sector: args.sector || null,
      p_neighbourhood: args.neighbourhood || null,
      p_state: args.filters?.state ?? null,
    }),
    "report",
  ) as InvoicesSummaryLine[];
}

/** Parcel Registrations, View = Summary: per status, the number of parcels and their area (all of them). */
export interface ParcelsSummaryLine {
  status: string;
  parcels: number;
  area: number;
}

export async function parcelsSummary(args: ReportArgs): Promise<ParcelsSummaryLine[]> {
  const supabase = await createClient();
  return unwrap(
    await supabase.rpc("report_parcel_registrations_summary", {
      p_from: args.from,
      p_to: args.to,
      p_district: args.district || null,
      p_section: args.section || null,
      p_sector: args.sector || null,
      p_neighbourhood: args.neighbourhood || null,
      p_type: args.filters?.regType ?? null,
      p_approval: args.filters?.approval ?? null,
    }),
    "report",
  ) as ParcelsSummaryLine[];
}

export async function reportSummary(
  from: string,
  to: string,
  place: { district: string | null; section: string | null; sector: string | null; neighbourhood: string | null },
): Promise<ReportSummary> {
  const supabase = await createClient();
  const district = place.district;
  const [counts, books] = await Promise.all([
    supabase.rpc("report_summary", {
      p_from: from,
      p_to: to,
      p_district: district,
      p_section: place.section,
      p_sector: place.sector,
      p_neighbourhood: place.neighbourhood,
    }),
    supabase.rpc("report_income_expense", { p_from: from, p_to: to, p_district: district }),
  ]);
  const rows = unwrap(books, "report") as IncomeRow[];
  const sum = (k: keyof IncomeRow) => rows.reduce((s, r) => s + Number(r[k]), 0);
  return {
    ...(unwrap(counts, "report summary") as Omit<ReportSummary, "income" | "expenses" | "cash_in" | "cash_out">),
    income: sum("income"),
    expenses: sum("expenses"),
    cash_in: sum("cash_in"),
    cash_out: sum("cash_out"),
  };
}

export async function accountTotals(from: string, to: string, client?: SupabaseClient) {
  const supabase = client ?? (await createClient());
  return unwrap(
    await supabase.rpc("report_accounts", { p_from: from, p_to: to }),
    "report",
  ) as AccountRow[];
}

export interface CashierRow {
  cashier_id: string;
  cashier_name: string;
  shifts: number;
  payments: number;
  amount: number;
  difference: number;
}

/** Default range: the current year to date. Accepts ?from=&to= in ISO dates. */
export function reportRange(sp: Record<string, string | undefined>) {
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  const today = new Date().toISOString().slice(0, 10);
  const from = iso.test(sp.from ?? "") ? sp.from! : `${today.slice(0, 4)}-01-01`;
  const to = iso.test(sp.to ?? "") ? sp.to! : today;
  return from <= to ? { from, to } : { from: to, to: from };
}

export function parcelKind(v: string | undefined): ParcelKind {
  return (PARCEL_KINDS as readonly string[]).includes(v ?? "") ? (v as ParcelKind) : "all";
}

export interface TransferRow {
  transfer_id: string;
  parcel_id: string | null;
  number: string;
  pun: string | null;
  kind: string;
  from_owners: string | null;
  to_owners: string | null;
  declared_value: number | null;
  district_so: string;
  district_en: string;
  created_at: string;
  decided_at: string | null;
  decided_by: string | null;
  status: string;
  duty_balance: number | null;
}
export interface DemolishedRow {
  demolition_id: string;
  parcel_id: string | null;
  number: string;
  pun: string | null;
  house_no: string | null;
  owners: string | null;
  district_so: string;
  district_en: string;
  neighbourhood_so: string | null;
  neighbourhood_en: string | null;
  demolition_date: string;
  reason: string | null;
  status: string;
  rebuilt: boolean;
}
/** Collections by branch: invoiced in the branch's district vs collected at the branch (0367). */
export interface CollectionsBranchRow {
  pos_id: string | null;
  branch: string | null;
  payments: number;
  invoiced: number;
  collected: number;
  difference: number;
}
/** Zone Statement: one line per piece of land in the zone (0367). */
export interface ZoneStatementRow {
  parcel_id: string;
  pun: string | null;
  account_no: string | null;
  owner: string | null;
  owner_phone: string | null;
  neighbourhood_so: string | null;
  neighbourhood_en: string | null;
  house_no: string | null;
  area_m2: number | null;
  status: string;
  invoiced: number;
  paid: number;
  balance: number;
}
export interface SurveyZoneRow {
  zone_id: string;
  code: string;
  name_so: string;
  name_en: string;
  district_so: string;
  district_en: string;
  surveyor: string | null;
  target: number;
  recorded: number;
  partial: number;
  registered: number;
  pct: number | null;
  owners_waiting: number;
  assigned_at: string;
  status: string;
}
export interface CertificateStatusRow {
  parcel_id: string;
  pun: string | null;
  owner: string | null;
  phone: string | null;
  district_so: string;
  district_en: string;
  neighbourhood_so: string | null;
  neighbourhood_en: string | null;
  serial: string | null;
  issued_at: string | null;
  expires_at: string | null;
  cert_status: "valid" | "expired" | "cancelled" | "none";
  owing: number;
}
export interface StaffActivityRow {
  user_id: string;
  staff: string;
  role: string | null;
  parcels_added: number;
  parcels_registered: number;
  payments: number;
  payments_amount: number;
  certificates: number;
  decisions: number;
  changes: number;
  last_active: string | null;
}
export interface MessageRow {
  template_code: string;
  channel: string;
  total: number;
  sent: number;
  waiting: number;
  failed: number;
  cancelled: number;
  rate: number | null;
}
