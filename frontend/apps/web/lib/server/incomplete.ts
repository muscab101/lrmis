import "server-only";
import type { Viewer } from "@/lib/server/auth";
import { createClient } from "@/lib/supabase/server";
import { listZones } from "./zones";
import { fullHouseNo } from "@/lib/house-no";

/** One unfinished item: what it is, a short detail, when, and where to finish it. */
export interface IncompleteRow {
  id: string;
  title: string;
  detail: string | null;
  /** A status code, translated by the page for its group. */
  status: string | null;
  amount?: number | null;
  at: string | null;
  href: string;
}

export interface IncompleteGroup {
  key:
    | "owners"
    | "parcels"
    | "zones"
    | "places"
    | "invoices"
    | "certificates"
    | "transfers"
    | "surveys"
    | "siteChecks"
    | "demolitions"
    | "billingRuns"
    | "unmatched"
    | "shifts"
    | "reprints"
    | "unprinted"
    | "campaigns";
  count: number;
  rows: IncompleteRow[];
  /** The page with the full list. */
  href: string;
  /** Only "places": land left to register, overall, per district and per neighbourhood. */
  remaining?: NeighbourhoodRemaining;
}

export interface RemainingFigures {
  total: number;
  registered: number;
  waiting: number;
  remaining: number;
}

export interface NeighbourhoodRemaining {
  totals: RemainingFigures & {
    neighbourhoods: number;
    not_started: number;
    waiting_places: number;
  };
  districts: (RemainingFigures & {
    id: string;
    name_so: string;
    name_en: string;
    neighbourhoods: number;
  })[];
  places: (RemainingFigures & {
    id: string;
    code: string;
    name_so: string;
    name_en: string;
    district_so: string;
    district_en: string;
  })[];
}

/** A few rows per list: the full list opens from its link. */
const LIMIT = 5;

type Rec = Record<string, unknown>;
const name = (v: unknown, lang: string) => {
  const o = v as { name_so?: string; name_en?: string } | null;
  return o ? ((lang === "so" ? o.name_so : o.name_en) ?? null) : null;
};

/** The result of a query, or its error thrown (an unread error would count as 0). */
function must<T extends { error: unknown }>(res: T): T {
  if (res.error) throw res.error;
  return res;
}

/**
 * Everything still unfinished that the viewer may see, newest first. Each group needs its view
 * permission, and the database only returns the viewer's districts (RLS).
 */
export async function incompleteWork(
  viewer: Viewer,
  lang: string,
  /** One district only; null = every district the viewer may see. */
  district: string | null = null,
): Promise<{ groups: IncompleteGroup[]; failed: IncompleteGroup["key"][] }> {
  const supabase = await createClient();
  const can = (p: Parameters<Viewer["can"]>[0]) => viewer.can(p);
  const inDistrict = district ? { district_id: district } : {};
  const jobs: Promise<IncompleteGroup | null>[] = [];
  const failed: IncompleteGroup["key"][] = [];
  // A group whose query fails doesn't break the page, and isn't shown as "nothing waiting": the page names it.
  const job = (
    key: IncompleteGroup["key"],
    load: () => Promise<IncompleteGroup>,
  ): Promise<IncompleteGroup | null> =>
    load().catch((err: unknown) => {
      console.error(`incomplete: ${key}`, err);
      failed.push(key);
      return null;
    });

  if (can("owners.view")) {
    jobs.push(
      job("owners", async () => {
        const { data, count } = must(
          await supabase
            .from("parties")
            .select("id, full_name, phone, created_at", { count: "exact" })
            .is("deleted_at", null)
            .is("registered_at", null)
            .match(inDistrict)
            .order("created_at", { ascending: false })
            .limit(LIMIT),
        );
        return {
          key: "owners",
          count: count ?? 0,
          href: "/owners",
          rows: ((data ?? []) as Rec[]).map((r) => ({
            id: r.id as string,
            title: r.full_name as string,
            detail: (r.phone as string | null) ?? null,
            status: null,
            at: r.created_at as string,
            href: `/owners/${r.id}`,
          })),
        };
      }),
    );
  }

  if (can("parcels.view")) {
    jobs.push(
      job("parcels", async () => {
        const { data, count } = must(
          await supabase
            .from("parcels")
            .select(
              "id, pun, house_no, status, created_at, neighbourhood:neighbourhoods(name_so, name_en)",
              { count: "exact" },
            )
            .is("deleted_at", null)
            .eq("layout", "house")
            .in("status", ["draft", "surveyed", "verified"])
            .match(inDistrict)
            .order("created_at", { ascending: false })
            .limit(LIMIT),
        );
        return {
          key: "parcels",
          count: count ?? 0,
          href: "/parcels/yet-to-register",
          rows: ((data ?? []) as Rec[]).map((r) => ({
            id: r.id as string,
            title:
              (r.pun as string | null) ??
              fullHouseNo(name(r.neighbourhood, lang), r.house_no as string | null) ??
              "—",
            detail: name(r.neighbourhood, lang),
            status: r.status as string,
            at: r.created_at as string,
            href: `/parcels/${r.id}`,
          })),
        };
      }),
    );
  }

  // Yet to register: survey zones still open (a surveyor sees their own), and neighbourhoods with land still waiting.
  if (can("surveys.view")) {
    jobs.push(
      job("zones", async () => {
        const open = await listZones(!can("surveys.approve"), "open");
        const zones = district ? open.filter((z) => z.district_id === district) : open;
        return {
          key: "zones",
          count: zones.length,
          href: "/parcels/yet-to-register?tab=zones",
          rows: zones.slice(0, LIMIT).map((z) => ({
            id: z.id,
            title: `${lang === "so" ? z.name_so : z.name_en} · ${z.code}`,
            detail: [
              z.surveyor,
              `${z.recorded}/${z.target}`,
              lang === "so" ? z.district_so : z.district_en,
            ]
              .filter(Boolean)
              .join(" · "),
            status: null,
            at: z.assigned_at,
            href: "/parcels/yet-to-register?tab=zones",
          })),
        };
      }),
    );
  }

  if (can("parcels.yet_to_register")) {
    jobs.push(
      job("places", async () => {
        const { data, error } = await supabase.rpc("neighbourhood_remaining", { p_limit: 50 });
        if (error) throw error;
        const summary = data as NeighbourhoodRemaining;
        return {
          key: "places",
          count: Number(summary.totals.waiting_places),
          href: "/parcels/yet-to-register?tab=waiting",
          rows: [],
          remaining: summary,
        };
      }),
    );
  }

  if (can("parcels.view")) {
    jobs.push(
      job("siteChecks", async () => {
        const { data, count } = must(
          await supabase
            .from("parcels")
            .select(
              "id, pun, house_no, site_check_requested_at, neighbourhood:neighbourhoods(name_so, name_en)",
              { count: "exact" },
            )
            .is("deleted_at", null)
            .eq("site_check_status", "pending")
            .match(inDistrict)
            .order("site_check_requested_at", { ascending: false })
            .limit(LIMIT),
        );
        return {
          key: "siteChecks",
          count: count ?? 0,
          href: "/surveys?tab=assigned",
          rows: ((data ?? []) as Rec[]).map((r) => ({
            id: r.id as string,
            title:
              (r.pun as string | null) ??
              fullHouseNo(name(r.neighbourhood, lang), r.house_no as string | null) ??
              "—",
            detail: name(r.neighbourhood, lang),
            status: null,
            at: r.site_check_requested_at as string | null,
            href: `/parcels/${r.id}`,
          })),
        };
      }),
    );
  }

  if (can("invoices.view")) {
    jobs.push(
      job("invoices", async () => {
        const { data, count } = must(
          await supabase
            .from("invoices")
            .select(
              "id, number, balance, due_date, status, parcel:parcels!inner(pun, status), fee_type:fee_types(name_so, name_en)",
              { count: "exact" },
            )
            .in("status", ["issued", "partially_paid"])
            // Bills that can be paid: land in partial registration is counted under Yet to register.
            .not("parcel.status", "in", "(draft,surveyed,verified)")
            .eq("parcel.building_state", "standing")
            .gt("balance", 0)
            .match(inDistrict)
            .order("due_date", { ascending: true })
            .limit(LIMIT),
        );
        return {
          key: "invoices",
          count: count ?? 0,
          href: "/invoices",
          rows: ((data ?? []) as Rec[]).map((r) => ({
            id: r.id as string,
            title: r.number as string,
            detail:
              [name(r.fee_type, lang), (r.parcel as { pun: string | null } | null)?.pun]
                .filter(Boolean)
                .join(" · ") || null,
            status: r.status as string,
            amount: Number(r.balance),
            at: r.due_date as string,
            href: `/invoices/${r.id}`,
          })),
        };
      }),
    );
  }

  if (can("certificates.view") && can("parcels.view")) {
    jobs.push(
      job("certificates", async () => {
        // Registered land that has no valid certificate yet (usually still unpaid): every plot is checked (0370).
        const { data } = must(
          await supabase.rpc("parcels_without_certificate", { p_limit: LIMIT, p_district: district }),
        );
        const missing = data as {
          count: number;
          rows: { id: string; pun: string | null; registered_at: string | null }[];
        };
        return {
          key: "certificates",
          count: Number(missing.count),
          href: "/documents/print?tab=issue",
          rows: missing.rows.map((r) => ({
            id: r.id,
            title: r.pun ?? "—",
            detail: null,
            status: null,
            at: r.registered_at,
            href: `/parcels/${r.id}`,
          })),
        };
      }),
    );
  }

  if (can("transfers.view")) {
    jobs.push(
      job("transfers", async () => {
        const { data, count } = must(
          await supabase
            .from("transfers")
            .select("id, number, status, created_at, parcel:parcels(pun)", { count: "exact" })
            .in("status", ["draft", "submitted"])
            .match(inDistrict)
            .order("created_at", { ascending: false })
            .limit(LIMIT),
        );
        return {
          key: "transfers",
          count: count ?? 0,
          href: "/transfers?f=submitted",
          rows: ((data ?? []) as Rec[]).map((r) => ({
            id: r.id as string,
            title: r.number as string,
            detail: (r.parcel as { pun: string | null } | null)?.pun ?? null,
            status: r.status as string,
            at: r.created_at as string,
            href: `/transfers/${r.id}`,
          })),
        };
      }),
    );
  }

  if (can("surveys.view")) {
    jobs.push(
      job("surveys", async () => {
        const { data, count } = must(
          await supabase
            .from("surveys")
            .select("id, status, due_date, created_at, application:applications(number)", {
              count: "exact",
            })
            .in("status", ["assigned", "in_progress", "submitted", "returned", "overlap_review"])
            .match(inDistrict)
            .order("created_at", { ascending: false })
            .limit(LIMIT),
        );
        return {
          key: "surveys",
          count: count ?? 0,
          href: "/surveys",
          rows: ((data ?? []) as Rec[]).map((r) => ({
            id: r.id as string,
            title: (r.application as { number: string } | null)?.number ?? "—",
            detail: null,
            status: r.status as string,
            at: (r.due_date as string | null) ?? (r.created_at as string),
            href: `/surveys/${r.id}`,
          })),
        };
      }),
    );
  }

  if (can("parcels.demolitions")) {
    jobs.push(
      job("demolitions", async () => {
        const { data, count } = must(
          await supabase
            .from("demolitions")
            .select("id, number, pun, owner_names, requested_at", { count: "exact" })
            .eq("status", "pending")
            .match(inDistrict)
            .order("requested_at", { ascending: false })
            .limit(LIMIT),
        );
        return {
          key: "demolitions",
          count: count ?? 0,
          href: "/demolished?tab=pending",
          rows: ((data ?? []) as Rec[]).map((r) => ({
            id: r.id as string,
            title: (r.pun as string | null) ?? (r.number as string),
            detail: (r.owner_names as string | null) ?? null,
            status: null,
            at: r.requested_at as string,
            href: `/demolished/${r.id}`,
          })),
        };
      }),
    );
  }

  if (can("billing.view")) {
    jobs.push(
      job("billingRuns", async () => {
        const { data, count } = must(
          await supabase
            .from("billing_runs")
            .select("id, number, status, total, created_at", { count: "exact" })
            .in("status", ["draft", "submitted", "approved", "generating"])
            // A run with no districts listed is for the whole city.
            .or(district ? `district_ids.cs.{${district}},district_ids.eq.{}` : "id.not.is.null")
            .order("created_at", { ascending: false })
            .limit(LIMIT),
        );
        return {
          key: "billingRuns",
          count: count ?? 0,
          href: "/billing/runs",
          rows: ((data ?? []) as Rec[]).map((r) => ({
            id: r.id as string,
            title: r.number as string,
            detail: null,
            status: r.status as string,
            amount: r.total == null ? null : Number(r.total),
            at: r.created_at as string,
            href: `/billing/runs/${r.id}`,
          })),
        };
      }),
    );
  }

  if (can("payments.view")) {
    jobs.push(
      job("unmatched", async () => {
        const { data, count } = must(
          await supabase
            .from("payments")
            .select("id, receipt_no, payer_name, amount_base, received_at", { count: "exact" })
            .eq("status", "unmatched")
            .match(inDistrict)
            .order("received_at", { ascending: false })
            .limit(LIMIT),
        );
        return {
          key: "unmatched",
          count: count ?? 0,
          href: "/payments?tab=unmatched",
          rows: ((data ?? []) as Rec[]).map((r) => ({
            id: r.id as string,
            title: r.receipt_no as string,
            detail: (r.payer_name as string | null) ?? null,
            status: null,
            amount: Number(r.amount_base),
            at: r.received_at as string,
            href: `/payments/${r.id}`,
          })),
        };
      }),
      job("shifts", async () => {
        // Closed by the cashier, waiting for approval.
        const { data, count } = must(
          await supabase
            .from("cashier_shifts")
            .select("id, number, counted_cash, closed_at", { count: "exact" })
            .eq("status", "closed")
            .match(inDistrict)
            .order("closed_at", { ascending: false })
            .limit(LIMIT),
        );
        return {
          key: "shifts",
          count: count ?? 0,
          href: "/payments?tab=shifts",
          rows: ((data ?? []) as Rec[]).map((r) => ({
            id: r.id as string,
            title: r.number as string,
            detail: null,
            status: null,
            amount: r.counted_cash == null ? null : Number(r.counted_cash),
            at: r.closed_at as string | null,
            href: "/payments?tab=shifts",
          })),
        };
      }),
    );
  }

  if (can("certificates.view")) {
    jobs.push(
      job("reprints", async () => {
        const { data, count } = must(
          await supabase
            .from("reprint_requests")
            .select(
              "id, requested_at, document:issued_documents!reprint_requests_document_id_fkey!inner(serial, district_id, parcel:parcels(pun))",
              { count: "exact" },
            )
            .eq("status", "pending")
            .match(district ? { "document.district_id": district } : {})
            .order("requested_at", { ascending: false })
            .limit(LIMIT),
        );
        return {
          key: "reprints",
          count: count ?? 0,
          href: "/documents/print?tab=reprints",
          rows: ((data ?? []) as Rec[]).map((r) => {
            const d = r.document as {
              serial: string;
              parcel: { pun: string | null } | null;
            } | null;
            return {
              id: r.id as string,
              title: d?.serial ?? "—",
              detail: d?.parcel?.pun ?? null,
              status: null,
              at: r.requested_at as string,
              href: "/documents/print?tab=reprints",
            };
          }),
        };
      }),
      job("unprinted", async () => {
        const { data, count } = must(
          await supabase
            .from("issued_documents")
            .select("id, serial, issued_at, parcel:parcels!inner(pun)", { count: "exact" })
            .eq("parcel.building_state", "standing")
            .eq("status", "valid")
            .eq("type", "certificate")
            .eq("print_count", 0)
            .match(inDistrict)
            .order("issued_at", { ascending: false })
            .limit(LIMIT),
        );
        return {
          key: "unprinted",
          count: count ?? 0,
          href: "/documents/print?tab=print",
          rows: ((data ?? []) as Rec[]).map((r) => ({
            id: r.id as string,
            title: r.serial as string,
            detail: (r.parcel as { pun: string | null } | null)?.pun ?? null,
            status: null,
            at: r.issued_at as string,
            href: `/documents/${r.id}`,
          })),
        };
      }),
    );
  }

  if (can("messages.view")) {
    jobs.push(
      job("campaigns", async () => {
        const { data, count } = must(
          await supabase
            .from("message_campaigns")
            .select("id, number, recipients, created_at", { count: "exact" })
            .eq("status", "draft")
            .or(
              district
                ? `district_id.eq.${district},district_ids.cs.{${district}}`
                : "id.not.is.null",
            )
            .order("created_at", { ascending: false })
            .limit(LIMIT),
        );
        return {
          key: "campaigns",
          count: count ?? 0,
          href: "/messages",
          rows: ((data ?? []) as Rec[]).map((r) => ({
            id: r.id as string,
            title: r.number as string,
            detail: null,
            status: null,
            at: r.created_at as string,
            href: "/messages",
          })),
        };
      }),
    );
  }

  const groups = (await Promise.all(jobs)).filter((g) => g !== null);
  return { groups, failed };
}

/** One district's figures. A figure the viewer may not see is left out (undefined), never shown as 0. */
export const FIGURES = [
  "capacity",
  "neighbourhoods",
  "registered",
  "waiting",
  "plots",
  "no_map",
  "no_type",
  "no_size",
  "no_house",
  "no_pun",
  "owners",
  "owners_waiting",
  "no_phone",
  "no_owner_type",
  "bills",
  "owed",
  "overdue",
  "overdue_owed",
  "payable",
  "payable_owed",
  "no_certificate",
  "unprinted",
  "expiring",
] as const;
export type Figures = Partial<Record<(typeof FIGURES)[number], number>>;

export interface IncompleteOverview {
  totals: Figures;
  districts: (Figures & { id: string; name_so: string; name_en: string })[];
  /** Waiting for a decision, with no list of their own on the page. Null = not for this viewer. */
  approvals: Partial<
    Record<
      "changes" | "movements" | "pos_waiting" | "pos_disputed" | "print_queue" | "invited",
      number | null
    >
  >;
  /** Parts that could not be read. */
  failed: OverviewPart[];
}

const PARTS = ["districts", "land", "owners", "bills", "certificates", "approvals"] as const;
export type OverviewPart = (typeof PARTS)[number];

/** Figures for the whole site (or one district), read side by side from the database (migration 0371). */
export async function incompleteOverview(
  viewer: Viewer,
  district: string | null,
): Promise<IncompleteOverview> {
  const supabase = await createClient();
  const failed: OverviewPart[] = [];
  const allowed: Record<OverviewPart, boolean> = {
    districts: true,
    land: viewer.can("parcels.view"),
    owners: viewer.can("owners.view"),
    bills: viewer.can("invoices.view"),
    certificates: viewer.can("certificates.view"),
    approvals: true,
  };
  const read = async (part: OverviewPart): Promise<Rec[]> => {
    if (!allowed[part]) return [];
    const { data, error } = await supabase.rpc("incomplete_part", {
      p_part: part,
      p_district: district,
    });
    if (error) {
      console.error(`incomplete: ${part}`, error);
      failed.push(part);
      return [];
    }
    return (data ?? []) as Rec[];
  };
  const [names, land, owners, bills, certificates, approvals] = await Promise.all(PARTS.map(read));

  const totals: Figures = {};
  // A part that was read but has no rows is a real 0; one not allowed or not read stays out.
  const start = (part: OverviewPart, keys: (typeof FIGURES)[number][]) => {
    if (allowed[part] && !failed.includes(part)) for (const k of keys) totals[k] = 0;
  };
  start("districts", ["capacity", "neighbourhoods"]);
  start("land", ["registered", "waiting", "plots", "no_map", "no_type", "no_size", "no_house", "no_pun"]);
  start("owners", ["owners", "owners_waiting", "no_phone", "no_owner_type"]);
  start("bills", ["bills", "owed", "overdue", "overdue_owed", "payable", "payable_owed"]);
  start("certificates", ["no_certificate", "unprinted", "expiring"]);

  const shown = FIGURES.filter((k) => totals[k] !== undefined);
  const byId = new Map<string, Rec>();
  for (const r of [...names!, ...land!, ...owners!, ...bills!, ...certificates!])
    byId.set(r.id as string, { ...byId.get(r.id as string), ...r });
  const districts = names!.map((d) => {
    const r = byId.get(d.id as string)!;
    const figures: Figures = {};
    for (const k of shown) {
      figures[k] = Number(r[k] ?? 0);
      totals[k]! += figures[k];
    }
    return {
      ...figures,
      id: d.id as string,
      name_so: d.name_so as string,
      name_en: d.name_en as string,
    };
  });
  return { totals, districts, approvals: (approvals![0] ?? {}) as IncompleteOverview["approvals"], failed };
}
