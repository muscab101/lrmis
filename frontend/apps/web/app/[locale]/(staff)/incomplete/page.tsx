import { NativeSelect } from "@dhulka/ui/form-controls";
import { cn } from "@dhulka/ui/lib/cn";
import { Alert, Mono, PageHeader } from "@dhulka/ui/misc";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@dhulka/ui/table";
import {
  ArrowRight,
  ArrowRightLeft,
  BadgeCheck,
  Banknote,
  CheckCircle2,
  CircleAlert,
  CircleHelp,
  Copy,
  FilePen,
  FileStack,
  Hammer,
  Landmark,
  Map as MapIcon,
  MapPin,
  MapPinned,
  MessageSquare,
  Printer,
  Receipt,
  Ruler,
  UserPlus,
  Users,
  Wallet,
} from "lucide-react";
import { getFormatter, getLocale, getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { LiveRefresh } from "@/components/dashboard/live-refresh";
import { AutoSubmitForm } from "@/components/forms/auto-submit-form";
import { listDistricts } from "@/lib/server/users";
import { requirePermission } from "@/lib/server/auth";
import { incompleteOverview, incompleteWork, type IncompleteGroup, type IncompleteOverview } from "@/lib/server/incomplete";
import { createClient } from "@/lib/supabase/server";

export async function generateMetadata() {
  const t = await getTranslations("incomplete");
  return { title: t("title") };
}

/** The page reads a lot, so it refreshes a little less often than the dashboard (and at once on coming back to it). */
const REFRESH_MS = 60_000;

const ICONS: Record<IncompleteGroup["key"], React.ReactNode> = {
  owners: <Users />,
  parcels: <MapPinned />,
  zones: <MapIcon />,
  places: <MapPin />,
  invoices: <Receipt />,
  certificates: <BadgeCheck />,
  transfers: <ArrowRightLeft />,
  surveys: <Ruler />,
  siteChecks: <CircleHelp />,
  demolitions: <Hammer />,
  billingRuns: <FileStack />,
  unmatched: <Banknote />,
  shifts: <Wallet />,
  reprints: <Copy />,
  unprinted: <Printer />,
  campaigns: <MessageSquare />,
};

/** Groups that are work to do or to decide, one by one (the others are big lists, shown in the cards at the top). */
const TASKS = ["siteChecks", "surveys", "zones", "transfers", "demolitions", "unmatched", "shifts", "billingRuns", "reprints", "campaigns"] as const;

/** Waiting counts with no list on this page. */
const APPROVALS: Record<keyof IncompleteOverview["approvals"], { icon: React.ReactNode; href: string }> = {
  changes: { icon: <FilePen />, href: "/parcels/changes" },
  pos_waiting: { icon: <Wallet />, href: "/collections?tab=pos" },
  pos_disputed: { icon: <CircleAlert />, href: "/collections?tab=corrections" },
  movements: { icon: <Landmark />, href: "/accounting?tab=deposits" },
  print_queue: { icon: <Printer />, href: "/documents/print?tab=print" },
  invited: { icon: <UserPlus />, href: "/admin/users?status=invited" },
};

/** Everything unfinished on the site: totals, what waits for a decision, missing details, every district, and the newest of each. */
export default async function IncompletePage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string>> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const viewer = await requirePermission(locale, "incomplete.view");
  const t = await getTranslations("incomplete");
  const tp = await getTranslations("stage.parcelStatus");
  const tb = await getTranslations("billing");
  const tl = await getTranslations("legal");
  const tsv = await getTranslations("surveys");
  const format = await getFormatter();
  const lang = await getLocale();
  const sp = await searchParams;

  // Only a district the viewer may see can be chosen; anything else shows all of theirs.
  const supabase = await createClient();
  const [allDistricts, { data: mine }] = await Promise.all([listDistricts(), supabase.rpc("user_district_ids")]);
  const allowed = new Set((mine as string[] | null) ?? []);
  const choices = allDistricts.filter((d) => allowed.has(d.id));
  const district = choices.some((d) => d.id === sp.district) ? sp.district! : null;

  const [all, over] = await Promise.all([incompleteWork(viewer, lang, district), incompleteOverview(viewer, district)]);

  const n = (v: number) => format.number(Number(v));
  const usd = (v: number, cents = true) => format.number(v, { style: "currency", currency: "USD", maximumFractionDigits: cents ? 2 : 0 });
  const label = (o: { name_so: string; name_en: string }) => (lang === "so" ? o.name_so : o.name_en);
  const group = (k: IncompleteGroup["key"]) => all.groups.find((g) => g.key === k);
  const f = over.totals;

  const statusText = (key: IncompleteGroup["key"], s: string | null) => {
    if (!s) return null;
    const pick = (tr: { has: (k: string) => boolean } & ((k: string) => string), k: string) => (tr.has(k) ? tr(k) : s);
    if (key === "parcels") return pick(tp, s);
    if (key === "invoices") return pick(tb, `invoiceStatus.${s}`);
    if (key === "transfers") return pick(tl, `status.${s}`);
    if (key === "surveys") return pick(tsv, `status.${s}`);
    if (key === "billingRuns") return pick(tb, `runStatus.${s}`);
    return s;
  };

  // One by one work: what waits now first, then (in one quiet line) what has nothing waiting.
  const tasks = [
    ...TASKS.flatMap((k) => {
      const g = group(k);
      return g ? [{ key: k as string, label: t(`groups.${k}`), count: g.count, href: g.href, icon: ICONS[k] }] : [];
    }),
    ...(Object.keys(APPROVALS) as (keyof typeof APPROVALS)[]).flatMap((k) => {
      const count = over.approvals[k];
      return count == null ? [] : [{ key: k as string, label: t(`approvals.${k}`), count: Number(count), href: APPROVALS[k].href, icon: APPROVALS[k].icon }];
    }),
  ];
  const waiting = tasks.filter((x) => x.count > 0).sort((a, b) => b.count - a.count);
  const clear = tasks.filter((x) => x.count === 0);

  // Saved, but with a detail still missing.
  const remapHref = `/parcels/yet-to-register?${new URLSearchParams({ tab: "zones", job: "remap", ...(district ? { district } : {}) })}`;
  const landHref = "/parcels";
  const ownersHref = viewer.can("owners.registered") ? "/owners?stage=all" : "/owners";
  const details = (
    [
      ["no_map", "plots", viewer.can("parcels.yet_to_register") ? remapHref : landHref],
      ["no_type", "plots", landHref],
      ["no_size", "plots", landHref],
      ["no_house", "plots", landHref],
      ["no_pun", "plots", landHref],
      ["no_phone", "owners", ownersHref],
      ["no_owner_type", "owners", ownersHref],
    ] as const
  )
    .map(([key, of, href]) => ({ key, of, href, count: f[key] ?? 0, total: f[of] ?? 0 }))
    .filter((x) => x.count > 0);

  // Land left to register, from each neighbourhood's capacity.
  const remaining = group("places")?.remaining;
  const capacity = remaining && (district ? remaining.districts.find((d) => d.id === district) : remaining.totals);
  const yetHref = `/parcels/yet-to-register?${new URLSearchParams({ tab: "waiting", ...(district ? { district } : {}) })}`;

  const columns = (
    [
      ["waiting", false],
      ["owners_waiting", false],
      ["no_phone", false],
      ["bills", false],
      ["owed", true],
      ["no_certificate", false],
      ["unprinted", false],
    ] as const
  ).filter(([k]) => f[k] !== undefined);
  const byDistrict = [...over.districts].sort((a, b) => (b.waiting ?? 0) - (a.waiting ?? 0) || (b.owed ?? 0) - (a.owed ?? 0) || label(a).localeCompare(label(b)));

  const lists = all.groups.filter((g) => g.count > 0 && g.rows.length > 0);
  const stacks = twoStacks(lists);
  const failed = [...all.failed.map((k) => t(`groups.${k}`)), ...over.failed.map((k) => t(`parts.${k}`))];
  const nothing =
    failed.length === 0 && lists.length === 0 && waiting.length === 0 && details.length === 0 && !f.waiting && !f.owners_waiting && !f.bills && !f.no_certificate && !f.unprinted && !f.expiring;
  const share = (part: number, whole: number) => (whole > 0 ? Math.min(100, Math.max(0, (part / whole) * 100)) : 0);
  const percent = (part: number, whole: number) => format.number(whole > 0 ? part / whole : 0, { style: "percent", maximumFractionDigits: 1 });
  const seesLand = viewer.can("parcels.registered");
  const seesOwners = viewer.can("owners.registered");

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("subtitle")}
        actions={
          choices.length > 1 ? (
            <AutoSubmitForm>
              <NativeSelect name="district" defaultValue={district ?? ""} aria-label={t("remaining.district")} className="min-w-48">
                <option value="">{t("allDistricts")}</option>
                {choices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {label(d)}
                  </option>
                ))}
              </NativeSelect>
            </AutoSubmitForm>
          ) : undefined
        }
      >
        <LiveRefresh every={REFRESH_MS} label={t("updatedAt", { time: format.dateTime(new Date(), { hour: "2-digit", minute: "2-digit", second: "2-digit" }) })} />
      </PageHeader>

      <div className="space-y-8">
        {failed.length > 0 && (
          <Alert tone="warning" title={t("failedTitle")}>
            {t("failedBody", { list: format.list(failed) })}
          </Alert>
        )}

        {nothing && (
          <div className="bg-card text-muted-foreground flex items-center gap-2 rounded-xl border p-5 text-sm">
            <CheckCircle2 className="text-success size-4" aria-hidden />
            {t("allDone")}
          </div>
        )}

        {/* The four big totals. */}
        <section aria-label={t("sections.totals")} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {f.waiting !== undefined && (
            <TotalCard
              href="/parcels"
              icon={<MapPinned />}
              label={t("totals.land")}
              value={n(f.waiting)}
              lines={seesLand ? [t("totals.landSub", { done: n(f.registered ?? 0), all: n(f.plots ?? 0) })] : []}
              bar={seesLand ? { value: share(f.registered ?? 0, f.plots ?? 0), label: t("totals.doneShare", { share: percent(f.registered ?? 0, f.plots ?? 0) }) } : null}
            />
          )}
          {f.owners_waiting !== undefined && (
            <TotalCard
              href="/owners"
              icon={<Users />}
              label={t("totals.owners")}
              value={n(f.owners_waiting)}
              lines={seesOwners ? [t("totals.ownersSub", { done: n((f.owners ?? 0) - f.owners_waiting), all: n(f.owners ?? 0) })] : []}
              bar={
                seesOwners
                  ? { value: share((f.owners ?? 0) - f.owners_waiting, f.owners ?? 0), label: t("totals.doneShare", { share: percent((f.owners ?? 0) - f.owners_waiting, f.owners ?? 0) }) }
                  : null
              }
            />
          )}
          {f.owed !== undefined && (
            <TotalCard
              href="/invoices"
              icon={<Receipt />}
              label={t("totals.money")}
              value={usd(f.owed, false)}
              lines={[
                t("totals.moneySub", { count: n(f.bills ?? 0), overdue: n(f.overdue ?? 0) }),
                t("totals.moneyPayable", { amount: usd(f.payable_owed ?? 0, false), count: n(f.payable ?? 0) }),
              ]}
            />
          )}
          {f.unprinted !== undefined && (
            <TotalCard
              href="/documents/print?tab=print"
              icon={<BadgeCheck />}
              label={t("totals.certificates")}
              value={n((f.no_certificate ?? 0) + f.unprinted)}
              lines={[
                t("totals.certificatesSub", { missing: n(f.no_certificate ?? 0), unprinted: n(f.unprinted) }),
                ...(f.expiring ? [t("totals.expiring", { count: n(f.expiring) })] : []),
              ]}
            />
          )}
        </section>

        <div className={cn("grid items-start gap-5", tasks.length > 0 && details.length > 0 && "lg:grid-cols-2")}>
          {/* Waiting for a person: each opens its list. */}
          {tasks.length > 0 && (
            <Panel title={t("sections.tasks")} hint={t("sections.tasksHint")} count={waiting.length > 0 ? n(waiting.reduce((s, x) => s + x.count, 0)) : null}>
              {waiting.length > 0 ? (
                <ul className="divide-y">
                  {waiting.map((x) => (
                    <li key={x.key}>
                      <Link href={x.href} className="hover:bg-muted/40 group flex items-center gap-3 px-4 py-3 text-sm">
                        <span className="bg-primary-soft text-primary grid size-8 shrink-0 place-items-center rounded-lg [&_svg]:size-4">{x.icon}</span>
                        <span className="min-w-0 flex-1 font-medium">{x.label}</span>
                        <span className="bg-status-pending/10 text-status-pending rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums">{n(x.count)}</span>
                        <ArrowRight className="text-muted-foreground size-4 rtl:rotate-180" aria-hidden />
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="flex items-center gap-2 px-4 py-4 text-sm">
                  <CheckCircle2 className="text-success size-4 shrink-0" aria-hidden />
                  {t("tasksClear")}
                </p>
              )}
              {clear.length > 0 && (
                <div className="border-t px-4 py-3">
                  <p className="text-muted-foreground mb-2 text-xs">{t("nothingWaiting")}</p>
                  <ul className="flex flex-wrap gap-1.5">
                    {clear.map((x) => (
                      <li key={x.key}>
                        <Link href={x.href} className="text-muted-foreground hover:text-foreground bg-muted/60 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs">
                          <CheckCircle2 className="text-success size-3" aria-hidden />
                          {x.label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Panel>
          )}

          {/* Saved, with a detail still missing. */}
          {details.length > 0 && (
            <Panel title={t("sections.details")} hint={t("sections.detailsHint")}>
              <ul className="divide-y">
                {details.map((x) => (
                  <li key={x.key}>
                    <Link href={x.href} className="hover:bg-muted/40 block px-4 py-3 text-sm">
                      <span className="flex items-baseline justify-between gap-3">
                        <span className="font-medium">{t(`details.${x.key}`)}</span>
                        <span className="shrink-0 tabular-nums">
                          <span className="font-semibold">{n(x.count)}</span>
                          <span className="text-muted-foreground ms-1.5 text-xs">{t(`details.of_${x.of}`, { all: n(x.total) })}</span>
                        </span>
                      </span>
                      <Bar value={share(x.count, x.total)} className="bg-warning" />
                    </Link>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </div>

        {/* Every district side by side; a name shows the whole page for that district. */}
        {!district && byDistrict.length > 1 && columns.length > 0 && (
          <Panel title={t("sections.districts")} hint={t("sections.districtsHint")}>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("remaining.district")}</TableHead>
                    {columns.map(([k]) => (
                      <TableHead key={k} className="text-end whitespace-nowrap">
                        {t(`columns.${k}`)}
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {byDistrict.map((d) => (
                    <TableRow key={d.id}>
                      <TableCell className="text-sm font-medium">
                        <Link href={`/incomplete?district=${d.id}`} className="hover:text-primary hover:underline">
                          {label(d)}
                        </Link>
                      </TableCell>
                      {columns.map(([k, money]) => (
                        <TableCell key={k} className={cn("text-end text-sm tabular-nums", !d[k] && "text-muted-foreground")}>
                          {money ? usd(d[k] ?? 0, false) : n(d[k] ?? 0)}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                  <TableRow className="bg-muted/40 font-semibold">
                    <TableCell className="text-sm">{t("remaining.total")}</TableCell>
                    {columns.map(([k, money]) => (
                      <TableCell key={k} className="text-end text-sm tabular-nums">
                        {money ? usd(f[k] ?? 0, false) : n(f[k] ?? 0)}
                      </TableCell>
                    ))}
                  </TableRow>
                </TableBody>
              </Table>
            </div>
          </Panel>
        )}

        {/* Land left to register, from each neighbourhood's capacity. */}
        {remaining && capacity && (
          <Panel id="places" title={t("remaining.title")} hint={t("remaining.hint")} href={yetHref} open={t("openList")}>
            <dl className="grid grid-cols-2 sm:grid-cols-4">
              {(["total", "registered", "waiting", "remaining"] as const).map((k) => (
                <div key={k} className="p-4">
                  <dt className="text-muted-foreground text-xs">{t(`remaining.${k}`)}</dt>
                  <dd className={cn("text-2xl font-semibold tabular-nums", k === "remaining" && "text-primary")}>{n(capacity[k])}</dd>
                </div>
              ))}
            </dl>
            {!district && (
              <>
                <p className="text-muted-foreground border-t px-4 py-2 text-xs">
                  {t("remaining.notStarted", { count: n(remaining.totals.not_started), all: n(remaining.totals.neighbourhoods) })}
                </p>
                {remaining.places.length > 0 && (
                  <details className="border-t">
                    <summary className="text-primary cursor-pointer px-4 py-2.5 text-sm hover:underline">{t("remaining.showNeighbourhoods")}</summary>
                    <RemainingTable
                      title={t("remaining.started")}
                      nameLabel={t("remaining.neighbourhood")}
                      heads={[t("remaining.total"), t("remaining.registered"), t("remaining.waiting"), t("remaining.remaining")]}
                      rows={remaining.places.map((p) => ({
                        ...p,
                        name: label(p),
                        sub: `${lang === "so" ? p.district_so : p.district_en} · ${p.code}`,
                        href: `/parcels?${new URLSearchParams({ stage: p.waiting > 0 ? "draft" : "registered", nbhd: p.id })}`,
                      }))}
                      n={n}
                    />
                  </details>
                )}
              </>
            )}
          </Panel>
        )}

        {/* The first few of each list, to open and finish. */}
        {lists.length > 0 && (
          <section className="space-y-3">
            <div>
              <h2 className="font-semibold">{t("sections.lists")}</h2>
              <p className="text-muted-foreground text-xs">{t("sections.listsHint")}</p>
            </div>
            {/* Two stacks on a wide screen, so a short card leaves no hole beside a tall one; one list in the usual order on a phone. */}
            <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
              {stacks.map((stack, i) => (
                <div key={i} className="contents lg:flex lg:min-w-0 lg:flex-1 lg:flex-col lg:gap-5">
                  {stack.map(({ group: g, order }) => (
                    <div key={g.key} className="min-w-0" style={{ order }}>
                      <Panel id={g.key} icon={ICONS[g.key]} title={t(`groups.${g.key}`)} count={n(g.count)} hint={t(`hints.${g.key}`)} href={g.href} open={t("openList")}>
                        <ul className="divide-y">
                          {g.rows.map((r) => (
                            <li key={r.id}>
                              <Link href={r.href} className="hover:bg-muted/40 flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                                <span className="min-w-0">
                                  <Mono className="block truncate">{r.title}</Mono>
                                  {r.detail && <span className="text-muted-foreground block truncate text-xs">{r.detail}</span>}
                                </span>
                                <span className="shrink-0 text-end">
                                  {r.amount != null && <span className="block font-medium tabular-nums">{usd(r.amount)}</span>}
                                  {statusText(g.key, r.status) && <span className="bg-muted inline-block rounded-full px-2 py-0.5 text-[11px]">{statusText(g.key, r.status)}</span>}
                                  {r.at && <span className="text-muted-foreground block text-[11px]">{format.dateTime(new Date(r.at), { dateStyle: "medium" })}</span>}
                                </span>
                              </Link>
                            </li>
                          ))}
                        </ul>
                        {g.count > g.rows.length && <p className="text-muted-foreground border-t px-4 py-2 text-xs">{t("andMore", { count: g.count - g.rows.length })}</p>}
                      </Panel>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </>
  );
}

/** Puts each card, in order, under the shorter of two stacks (heights in pixels, close enough to balance them). */
function twoStacks(lists: IncompleteGroup[]) {
  const stacks: { group: IncompleteGroup; order: number }[][] = [[], []];
  const heights = [0, 0];
  lists.forEach((group, order) => {
    const rows = group.rows.reduce((sum, r) => sum + 21 + Math.max(r.detail ? 36 : 20, (r.amount != null ? 20 : 0) + (r.status ? 21 : 0) + (r.at ? 17 : 0)), 0);
    const to = heights[1]! < heights[0]! ? 1 : 0;
    stacks[to]!.push({ group, order });
    heights[to]! += 110 + rows + (group.count > group.rows.length ? 33 : 0);
  });
  return stacks;
}

/** A thin bar for a share of the whole (0–100). The number beside it says the same, so it is hidden from screen readers. */
function Bar({ value, className }: { value: number; className: string }) {
  return (
    <span className="bg-muted mt-2 block h-1.5 overflow-hidden rounded-full" aria-hidden>
      <span className={cn("block h-full rounded-full", className)} style={{ width: `${value > 0 ? Math.max(value, 0.5) : 0}%` }} />
    </span>
  );
}

/** One big total, with what it is made of; opens the list behind it. */
function TotalCard({
  href,
  icon,
  label,
  value,
  lines,
  bar = null,
}: {
  href: string;
  icon: React.ReactNode;
  label: string;
  value: string;
  lines: string[];
  bar?: { value: number; label: string } | null;
}) {
  return (
    <Link href={href} className="bg-card hover:border-primary/40 block rounded-xl border p-4 shadow-xs transition-colors">
      <span className="flex items-start justify-between gap-3">
        <span className="text-muted-foreground text-sm font-medium">{label}</span>
        <span className="text-primary shrink-0 [&_svg]:size-5">{icon}</span>
      </span>
      <span className="mt-2 block text-2xl font-semibold tracking-tight tabular-nums">{value}</span>
      {bar && <Bar value={bar.value} className="bg-success" />}
      <span className="text-muted-foreground mt-1.5 block space-y-0.5 text-xs">
        {bar && <span className="block">{bar.label}</span>}
        {lines.map((l) => (
          <span key={l} className="block">
            {l}
          </span>
        ))}
      </span>
    </Link>
  );
}

/** A card with a title line, a short explanation and (when there is one) the link to its full list. */
function Panel({
  id,
  icon,
  title,
  hint,
  count = null,
  href,
  open,
  children,
}: {
  id?: string;
  icon?: React.ReactNode;
  title: string;
  hint: string;
  count?: string | null;
  href?: string;
  open?: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="bg-card min-w-0 scroll-mt-20 overflow-hidden rounded-xl border shadow-xs">
      <header className="flex items-center justify-between gap-3 border-b p-4">
        <div className="flex min-w-0 items-center gap-3">
          {icon && <span className="text-primary shrink-0 [&_svg]:size-5">{icon}</span>}
          <div className="min-w-0">
            <h2 className="font-semibold">
              {title} {count && <span className="text-muted-foreground font-normal">({count})</span>}
            </h2>
            <p className="text-muted-foreground text-xs">{hint}</p>
          </div>
        </div>
        {href && open && (
          <Link href={href} className="text-primary shrink-0 text-sm hover:underline">
            {open}
          </Link>
        )}
      </header>
      {children}
    </section>
  );
}

function RemainingTable({
  title,
  nameLabel,
  heads,
  rows,
  n,
}: {
  title: string;
  nameLabel: string;
  heads: string[];
  rows: { id: string; name: string; sub: string | null; href: string | null; total: number; registered: number; waiting: number; remaining: number }[];
  n: (v: number) => string;
}) {
  return (
    <div className="min-w-0">
      <h3 className="px-4 pt-3 pb-1 text-sm font-medium">{title}</h3>
      <div className="max-h-96 overflow-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{nameLabel}</TableHead>
              {heads.map((h) => (
                <TableHead key={h} className="text-end">
                  {h}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="text-sm">
                  {r.href ? (
                    <Link href={r.href} className="hover:text-primary">
                      {r.name}
                    </Link>
                  ) : (
                    r.name
                  )}
                  {r.sub && <span className="text-muted-foreground block text-xs">{r.sub}</span>}
                </TableCell>
                <TableCell className="text-end text-sm tabular-nums">{n(r.total)}</TableCell>
                <TableCell className="text-end text-sm tabular-nums">{n(r.registered)}</TableCell>
                <TableCell className="text-end text-sm tabular-nums">{n(r.waiting)}</TableCell>
                <TableCell className="text-end text-sm font-medium tabular-nums">{n(r.remaining)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
