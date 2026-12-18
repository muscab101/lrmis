import { Card, CardContent } from "@dhulka/ui/card";
import { Skeleton } from "@dhulka/ui/misc";
import { useTranslations } from "next-intl";

/** The shapes pages come in; the loading outline looks like the page that is coming. */
export type PageShape =
  | "list"
  | "split"
  | "home"
  | "overview"
  | "collections"
  | "cards"
  | "reports"
  | "incomplete"
  | "dashboard"
  | "map"
  | "detail"
  | "form"
  | "chat"
  | "document"
  | "card"
  | "tiles";

/**
 * What shows while a page is still coming (a slow network or a slow page): the shimmering outline of that kind of page,
 * instead of a blank screen or a page that looks stuck. "Loading…" is said to screen readers only.
 *
 * Built from the real pieces and sizes — the page header (its spacing and the line under it), Card and its padding,
 * the table's tinted header and row height, 40px fields, 36px buttons — so nothing moves when the page arrives.
 */
/**
 * What sits around a list page's table, so the outline matches that page: tabs under the title, buttons beside it,
 * number chips in the header or in a row under it, a form card above the table, and the search strip in the table card.
 */
export type ListParts = {
  /** Buttons at the right of the title. */
  actions?: number;
  /** Tabs under the title (inside the header). */
  tabs?: number;
  /** Number chips inside the header (under the title). */
  headChips?: number;
  /** Filter boxes inside the header (e.g. Audit, Activity). */
  headFields?: number;
  /** The coloured paid/owing bar in the header (Invoices). */
  bar?: boolean;
  /** A row of number chips under the header. */
  chips?: number;
  /** Tabs under the number chips, with their own line (Demolished). */
  tabsBelow?: number;
  /** A small switch of choices above the table (Applications). */
  segs?: number;
  /** A card with a form above the table (find a plot, upload a file, assign zones). */
  topCard?: boolean;
  /** The search/filter strip at the top of the table card (default: shown). */
  strip?: boolean;
  /** "cards": the grid's columns, e.g. "md:grid-cols-2" or "lg:grid-cols-[1fr_1.2fr]". */
  grid?: string;
  /**
   * "cards": the cards in order — facts (label/value pairs), map, table, list, form — with ":2" to span the full width
   * (e.g. ["facts", "map", "table:2"]).
   */
  items?: string[];
  /** The whole page's width when the page sits in a narrow column, e.g. "mx-auto max-w-xl". */
  width?: string;
  /** "form": a narrow card beside the form (e.g. what will happen). */
  side?: boolean;
};

export function PageLoading({ shape = "list", ...parts }: { shape?: PageShape } & ListParts) {
  const t = useTranslations("common");
  // Heard by screen readers; nothing written on screen.
  const label = <span className="sr-only">{t("loading")}</span>;
  return (
    <div role="status" aria-live="polite" aria-busy="true" className={parts.width}>
      {shape !== "card" && shape !== "document" && shape !== "home" && <Title parts={parts} />}
      {shape !== "map" && shape !== "chat" && label}
      <div className="space-y-4">
        <Body shape={shape} label={label} parts={parts} />
      </div>
    </div>
  );
}

/** The page header: the same spacing and line under it as PageHeader, a title the height of its heading. */
function Title({ parts }: { parts: ListParts }) {
  return (
    <div className="mb-5 space-y-4 border-b pb-5 sm:mb-7 sm:space-y-5 sm:pb-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0 space-y-1.5">
          <Skeleton className="h-[27px] w-56 max-w-full sm:h-8" />
          <Skeleton className="h-5 w-80 max-w-full" />
        </div>
        {!!parts.actions && (
          <div className="flex flex-wrap items-center gap-2">
            {Array.from({ length: parts.actions }, (_, i) => (
              <Skeleton key={i} className="h-9 w-28" />
            ))}
          </div>
        )}
      </div>
      {!!parts.headChips && (
        <Chips n={parts.headChips} className="flex flex-wrap gap-x-10 gap-y-4" />
      )}
      {!!parts.headFields && (
        <div className="flex flex-wrap gap-2">
          {Array.from({ length: parts.headFields }, (_, i) => (
            <Skeleton key={i} className={`h-10 ${["w-44", "w-36", "w-64"][i % 3]}`} />
          ))}
          <Skeleton className="h-10 w-20" />
        </div>
      )}
      {parts.bar && (
        <div className="space-y-2">
          <Skeleton className="h-1.5 max-w-xl rounded-full" />
          <Skeleton className="h-3 w-72 max-w-full" />
        </div>
      )}
      {!!parts.tabs && <Tabs n={parts.tabs} />}
    </div>
  );
}

/** Tabs as tabClass draws them: names 36px high, 20px apart. */
function Tabs({ n, className }: { n: number; className?: string }) {
  return (
    <div className={`flex flex-wrap gap-5 ${className ?? ""}`}>
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="flex h-9 items-center px-1 pb-1.5">
          <Skeleton className={`h-4 ${["w-28", "w-24", "w-20", "w-32", "w-24"][i % 5]}`} />
        </div>
      ))}
    </div>
  );
}

/** KpiChip: the thin bar at the start, a small caps label, the big number. */
function Chips({ n, className }: { n: number; className: string }) {
  return (
    <div className={className}>
      {Array.from({ length: n }, (_, i) => (
        <div
          key={i}
          className="before:bg-foreground/10 relative min-w-32 space-y-2 ps-3 before:absolute before:inset-y-0.5 before:start-0 before:w-0.5"
        >
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-6 w-24" />
        </div>
      ))}
    </div>
  );
}

/** A table as the real one draws it: the tinted header row, then rows of the same height with lines between. */
function TableRows({ rows, cols = 5 }: { rows: number; cols?: number }) {
  const widths = ["w-24", "w-32", "w-20", "w-28", "w-16", "w-24"];
  return (
    <div>
      <div className="bg-primary/[0.07] dark:bg-primary/[0.05] border-foreground/10 flex h-10 items-center gap-6 border-b px-3">
        {Array.from({ length: cols }, (_, i) => (
          <Skeleton
            key={i}
            className={`h-3 ${widths[i % widths.length]} ${i >= 2 ? "hidden md:block" : ""}`}
          />
        ))}
      </div>
      {Array.from({ length: rows }, (_, r) => (
        <div
          key={r}
          className="border-foreground/[0.07] flex h-[41px] items-center gap-6 border-b px-3 last:border-0"
        >
          {Array.from({ length: cols }, (_, i) => (
            <Skeleton
              key={i}
              className={`h-4 ${widths[(i + r) % widths.length]} ${i >= 2 ? "hidden md:block" : ""}`}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

/** A label with its 40px box, as on a form. */
const FieldRows = ({ n }: { n: number }) =>
  Array.from({ length: n }, (_, i) => (
    <div key={i} className="grid gap-1.5">
      <Skeleton className="h-4 w-28" />
      <Skeleton className="h-10 w-full" />
    </div>
  ));

/** A card with its title line, as the detail pages draw them. */
function Panel({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <section className={`bg-card shadow-xs rounded-xl border p-4 sm:p-5 ${className ?? ""}`}>
      <Skeleton className="mb-4 h-5 w-40" />
      {children}
    </section>
  );
}

/** Number cards (StatCard): a label with its icon, the big number, a small line under it. */
function StatCards({ n, className }: { n: number; className: string }) {
  return (
    <div className={className}>
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="bg-card shadow-xs space-y-2.5 rounded-xl border p-4">
          <div className="flex items-start justify-between gap-3">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="size-5 rounded" />
          </div>
          <Skeleton className="h-7 w-32 max-w-full" />
          <Skeleton className="h-3 w-24" />
        </div>
      ))}
    </div>
  );
}

/** Lines of a list, each a name with a number at the end. */
function ListLines({ n }: { n: number }) {
  return (
    <div className="divide-y">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="flex items-center justify-between gap-3 py-2.5">
          <Skeleton className={`h-4 ${["w-40", "w-32", "w-44", "w-36"][i % 4]} max-w-[70%]`} />
          <Skeleton className="h-4 w-14" />
        </div>
      ))}
    </div>
  );
}

/** The form card: fields in two columns, a larger box, the buttons. */
function FormCard({ className }: { className?: string }) {
  return (
    <Card className={className}>
      <CardContent className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <FieldRows n={6} />
        </div>
        <Skeleton className="h-24 w-full" />
        <div className="flex justify-end gap-2">
          <Skeleton className="h-9 w-24" />
          <Skeleton className="h-9 w-28" />
        </div>
      </CardContent>
    </Card>
  );
}

const SPAN_ALL = {
  sm: "sm:col-span-full",
  md: "md:col-span-full",
  lg: "lg:col-span-full",
  xl: "xl:col-span-full",
} as const;

/** One card of a record's page. ":2" makes it span the whole row of the grid. */
function ItemCard({ item, grid }: { item: string; grid: string }) {
  const [kind, span] = item.split(":");
  const bp = (grid.match(/^(sm|md|lg|xl):/)?.[1] ?? "md") as keyof typeof SPAN_ALL;
  const wide = span === "2" ? SPAN_ALL[bp] : "";
  switch (kind) {
    case "map":
      return <Skeleton className={`h-72 rounded-xl ${wide}`} />;
    case "table":
      return (
        <Card className={`overflow-hidden ${wide}`}>
          <CardContent className="border-b">
            <Skeleton className="h-5 w-40" />
          </CardContent>
          <TableRows rows={5} />
        </Card>
      );
    case "list":
      return (
        <Panel className={wide}>
          <ListLines n={6} />
        </Panel>
      );
    case "form":
      return <FormCard className={wide} />;
    default:
      return (
        <Panel className={wide}>
          <div className="grid gap-x-10 gap-y-4 sm:grid-cols-2">
            {Array.from({ length: span === "2" ? 8 : 6 }, (_, i) => (
              <div key={i} className="space-y-1.5">
                <Skeleton className="h-3.5 w-24" />
                <Skeleton className={`h-5 ${["w-40", "w-32", "w-28"][i % 3]} max-w-full`} />
              </div>
            ))}
          </div>
        </Panel>
      );
  }
}

function Body({
  shape,
  label,
  parts,
}: {
  shape: PageShape;
  label: React.ReactNode;
  parts: ListParts;
}) {
  switch (shape) {
    // Number cards across the top, two charts, then a list.
    case "dashboard":
      return (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => (
              <Card key={i}>
                <CardContent className="space-y-2">
                  <Skeleton className="h-3.5 w-24" />
                  <Skeleton className="h-8 w-32 max-w-full" />
                  <Skeleton className="h-3 w-20" />
                </CardContent>
              </Card>
            ))}
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            {Array.from({ length: 2 }, (_, i) => (
              <Card key={i}>
                <CardContent className="space-y-3">
                  <Skeleton className="h-5 w-40" />
                  <Skeleton className="h-52 w-full" />
                </CardContent>
              </Card>
            ))}
          </div>
          <Card className="overflow-hidden">
            <TableRows rows={4} />
          </Card>
        </>
      );
    // Reports: Report Types beside Report Parameters (fields, then Generate Report), the results card under them.
    case "reports":
      return (
        <>
          <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
            <Card className="self-start overflow-hidden">
              <div className="bg-primary/8 border-primary/10 flex items-center gap-2.5 border-b px-5 py-3">
                <Skeleton className="size-4.5 rounded" />
                <Skeleton className="h-4 w-28" />
              </div>
              <CardContent className="py-4">
                <div className="grid gap-1">
                  <Skeleton className="h-3.5 w-14" />
                  <Skeleton className="h-10 w-full" />
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-5">
                <Skeleton className="mb-3 h-4 w-36" />
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {Array.from({ length: 6 }, (_, i) => (
                    <div key={i} className="grid gap-1">
                      <Skeleton className="h-3.5 w-24" />
                      <Skeleton className="h-10 w-full" />
                    </div>
                  ))}
                </div>
                <div className="mt-4 flex justify-end border-t pt-4">
                  <Skeleton className="h-9 w-full sm:w-40" />
                </div>
              </CardContent>
            </Card>
          </div>
          <Card className="overflow-hidden">
            <div className="grid place-items-center gap-3 px-6 py-14">
              <Skeleton className="size-10 rounded-lg" />
              <Skeleton className="h-4 w-48" />
              <Skeleton className="h-3.5 w-72 max-w-full" />
            </div>
          </Card>
        </>
      );
    // Incomplete: "My work" — six job cards (icon, name, "n waiting" pill, lines with a number), then the
    // "Yet to register by neighbourhood" card with its four big totals. Same classes as MyWork and the page.
    case "incomplete":
      return (
        <div className="space-y-8">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="bg-card shadow-xs rounded-xl border p-4">
                <div className="flex items-start justify-between gap-3">
                  <Skeleton className="h-4 w-28" />
                  <Skeleton className="size-5 rounded" />
                </div>
                <Skeleton className="mt-2 h-8 w-32 max-w-full" />
                {i < 2 && <Skeleton className="mt-2 h-1.5 w-full rounded-full" />}
                <Skeleton className="mt-2 h-3 w-16" />
                <Skeleton className="mt-1.5 h-3 w-48 max-w-full" />
              </div>
            ))}
          </div>
          <div className="grid items-start gap-5 lg:grid-cols-2">
            {[4, 7].map((lines, i) => (
              <div key={i} className="bg-card shadow-xs rounded-xl border">
                <div className="space-y-1.5 border-b p-4">
                  <Skeleton className="h-4 w-40" />
                  <Skeleton className="h-3 w-64 max-w-full" />
                </div>
                <ul className="divide-y">
                  {Array.from({ length: lines }, (_, j) => (
                    <li key={j} className="px-4 py-3">
                      <div className="flex items-center justify-between gap-3">
                        <Skeleton className={`h-4 ${["w-36", "w-44", "w-40"][j % 3]} max-w-[60%]`} />
                        <Skeleton className="h-4 w-20" />
                      </div>
                      {i === 1 && <Skeleton className="mt-2 h-1.5 w-full rounded-full" />}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <div className="bg-card shadow-xs rounded-xl border">
            <div className="space-y-1.5 border-b p-4">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-3 w-72 max-w-full" />
            </div>
            <ul className="divide-y">
              {Array.from({ length: 8 }, (_, i) => (
                <li key={i} className="flex items-center justify-between gap-3 px-4 py-3">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-4 w-1/2" />
                </li>
              ))}
            </ul>
          </div>
        </div>
      );
    // The map fills the page; the spinner sits in its middle.
    case "map":
      return (
        <div className="relative">
          <Skeleton className="h-[calc(100dvh-14rem)] min-h-[420px] w-full rounded-lg" />
          {label}
        </div>
      );
    // One record: its details on the left, a map or side panel on the right, then its lists.
    case "detail":
      return (
        <>
          <div className="flex flex-wrap gap-2">
            <Skeleton className="h-6 w-24 rounded-full" />
            <Skeleton className="h-6 w-20 rounded-full" />
            <Skeleton className="h-9 w-32" />
          </div>
          <div className="grid gap-4 lg:grid-cols-[1fr_minmax(0,22rem)]">
            <Card>
              <CardContent className="grid gap-4 sm:grid-cols-2">
                {Array.from({ length: 8 }, (_, i) => (
                  <div key={i} className="space-y-1.5">
                    <Skeleton className="h-3.5 w-24" />
                    <Skeleton className="h-5 w-40 max-w-full" />
                  </div>
                ))}
              </CardContent>
            </Card>
            <Skeleton className="h-72 rounded-lg" />
          </div>
          <Card className="overflow-hidden">
            <CardContent className="border-b">
              <Skeleton className="h-5 w-40" />
            </CardContent>
            <TableRows rows={3} />
          </Card>
        </>
      );
    // Labels and boxes, then the save button (a narrow card beside it on some pages).
    case "form":
      if (parts.side)
        return (
          <div className="grid gap-5 lg:grid-cols-[1fr_18rem]">
            <FormCard />
            <Card className="h-fit">
              <CardContent className="space-y-3">
                <Skeleton className="h-5 w-32" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-4/5" />
                <Skeleton className="h-4 w-3/5" />
              </CardContent>
            </Card>
          </div>
        );
      return <FormCard className={parts.width ? undefined : "max-w-3xl"} />;
    // The staff home: its own greeting header (no line under it), four number cards, then the chart and the latest
    // applications on the left with three small panels on the right.
    case "home":
      return (
        <div className="space-y-5">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-2">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-8 w-64 max-w-full" />
              <Skeleton className="h-4 w-72 max-w-full" />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Skeleton className="h-9 w-56 rounded-lg" />
              <Skeleton className="h-8 w-24" />
            </div>
          </div>
          <StatCards n={4} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" />
          <div className="grid gap-5 xl:grid-cols-3">
            <div className="space-y-5 xl:col-span-2">
              <Panel>
                <div className="grid gap-4 lg:grid-cols-[13rem_1fr]">
                  <div className="space-y-3">
                    <Skeleton className="h-9 w-36" />
                    <Skeleton className="h-4 w-28" />
                    <Skeleton className="h-4 w-full" />
                    <Skeleton className="h-4 w-full" />
                  </div>
                  <Skeleton className="h-56 w-full" />
                </div>
              </Panel>
              <Panel>
                <TableRows rows={5} />
              </Panel>
            </div>
            <div className="space-y-5">
              <Panel>
                <Skeleton className="h-32 w-full" />
              </Panel>
              <Panel>
                <Skeleton className="mx-auto size-32 rounded-full" />
              </Panel>
              <Panel>
                <ListLines n={4} />
              </Panel>
            </div>
          </div>
        </div>
      );
    // Accounting (Overview tab): the dates, four number cards, the chart beside a side card, then three cards.
    case "overview":
      return (
        <>
          <div className="flex flex-wrap gap-2">
            <Skeleton className="h-9 w-36" />
            <Skeleton className="h-9 w-36" />
            <Skeleton className="h-9 w-20" />
          </div>
          <StatCards n={4} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" />
          <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <Panel>
              <Skeleton className="h-64 w-full" />
            </Panel>
            <Panel>
              <ListLines n={6} />
            </Panel>
          </div>
          <div className="grid gap-4 lg:grid-cols-3">
            {Array.from({ length: 3 }, (_, i) => (
              <Panel key={i}>
                <ListLines n={4} />
              </Panel>
            ))}
          </div>
        </>
      );
    // Collections (Dashboard tab): three money cards, the by-channel card, then two cards side by side.
    case "collections":
      return (
        <>
          <StatCards n={3} className="grid gap-5 sm:grid-cols-3" />
          <Panel>
            <ListLines n={4} />
          </Panel>
          <div className="grid gap-5 lg:grid-cols-2">
            <Panel>
              <ListLines n={5} />
            </Panel>
            <Panel>
              <TableRows rows={5} cols={4} />
            </Panel>
          </div>
        </>
      );
    // One record's page: its cards in that page's grid (facts, a map, tables, lists, a form).
    case "cards":
      return (
        <>
          {!!parts.chips && (
            <Chips
              n={parts.chips}
              className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8"
            />
          )}
          {!!parts.segs && (
            <div className="bg-muted inline-flex w-fit gap-1 rounded-lg p-1">
              {Array.from({ length: parts.segs }, (_, i) => (
                <Skeleton key={i} className="h-7 w-24 rounded-md" />
              ))}
            </div>
          )}
          <div className={`grid items-start gap-5 ${parts.grid ?? ""}`}>
            {(parts.items ?? ["facts", "table:2"]).map((item, i) => (
              <ItemCard key={i} item={item} grid={parts.grid ?? ""} />
            ))}
          </div>
        </>
      );
    // Conversations on the left, messages and the box to write in on the right.
    case "chat":
      return (
        <div className="grid h-[calc(100dvh-14rem)] min-h-[420px] gap-4 md:grid-cols-[18rem_1fr]">
          <Card className="hidden md:block">
            <CardContent className="space-y-3 p-3 sm:p-3">
              {Array.from({ length: 7 }, (_, i) => (
                <div key={i} className="flex items-center gap-3">
                  <Skeleton className="size-9 shrink-0 rounded-full" />
                  <div className="w-full space-y-1.5">
                    <Skeleton className="h-3.5 w-28" />
                    <Skeleton className="h-3 w-40 max-w-full" />
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
          <Card className="flex flex-col">
            <CardContent className="flex flex-1 flex-col gap-3">
              {label}
              <Skeleton className="h-12 w-2/3 rounded-2xl" />
              <Skeleton className="ms-auto h-10 w-1/2 rounded-2xl" />
              <Skeleton className="h-16 w-3/5 rounded-2xl" />
              <Skeleton className="ms-auto h-10 w-2/5 rounded-2xl" />
              <Skeleton className="mt-auto h-10 w-full" />
            </CardContent>
          </Card>
        </div>
      );
    // A printed sheet (certificate, card, receipt) in the middle.
    case "document":
      return (
        <div className="grid place-items-center py-6">
          <div className="w-full max-w-2xl space-y-4 rounded-md border bg-white/40 p-6 sm:p-8 dark:bg-white/5">
            <Skeleton className="mx-auto h-10 w-56 max-w-full" />
            <Skeleton className="mx-auto h-4 w-72 max-w-full" />
            <div className="space-y-3 pt-4">
              {Array.from({ length: 6 }, (_, i) => (
                <Skeleton key={i} className="h-5 w-full" />
              ))}
            </div>
            <div className="flex justify-between pt-6">
              <Skeleton className="size-20" />
              <Skeleton className="h-10 w-40" />
            </div>
          </div>
        </div>
      );
    // The sign-in pages: a large heading and its line sitting on the page (no card), the fields, the wide button.
    case "card":
      return (
        <section>
          <div className="mb-10 space-y-3">
            <Skeleton className="h-[34px] w-64 max-w-full sm:h-10 lg:h-11" />
            <Skeleton className="h-6 w-full max-w-sm sm:h-7" />
          </div>
          <div className="space-y-4">
            <FieldRows n={2} />
            <Skeleton className="h-12 w-full rounded-[10px]" />
          </div>
        </section>
      );
    // Big buttons or cards to choose from (the citizen portal).
    case "tiles":
      return (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <Card key={i}>
              <CardContent className="space-y-3">
                <Skeleton className="size-10 rounded-lg" />
                <Skeleton className="h-5 w-40 max-w-full" />
                <Skeleton className="h-4 w-full" />
              </CardContent>
            </Card>
          ))}
        </div>
      );
    // The cashier desk: the take-payment form on the left, today's list on the right.
    case "split":
      return (
        <>
          <Skeleton className="h-16 w-full rounded-xl" />
          <div className="grid gap-5 lg:grid-cols-[1.3fr_1fr]">
            <Card>
              <CardContent className="space-y-4">
                <Skeleton className="h-5 w-40" />
                <FieldRows n={3} />
                <Skeleton className="h-10 w-full" />
              </CardContent>
            </Card>
            <Card className="h-fit overflow-hidden">
              <TableRows rows={6} cols={3} />
            </Card>
          </div>
        </>
      );
    // A list page: what sits above the table on that page, then the card with its search strip and the table.
    default:
      return (
        <>
          {!!parts.chips && (
            <Chips
              n={parts.chips}
              className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6"
            />
          )}
          {!!parts.tabsBelow && <Tabs n={parts.tabsBelow} className="mb-5 border-b" />}
          {!!parts.segs && (
            <div className="bg-card mb-4 inline-flex w-fit gap-1 rounded-lg border p-0.5">
              {Array.from({ length: parts.segs }, (_, i) => (
                <Skeleton key={i} className="h-7 w-24 rounded-md" />
              ))}
            </div>
          )}
          {parts.topCard && (
            <Card className="mb-5">
              <CardContent className="space-y-3">
                <Skeleton className="h-5 w-40" />
                <div className="flex flex-wrap items-end gap-2">
                  <Skeleton className="h-10 w-full max-w-sm" />
                  <Skeleton className="h-10 w-24" />
                </div>
              </CardContent>
            </Card>
          )}
          <Card className="overflow-hidden">
            {parts.strip !== false && (
              <div className="flex flex-wrap items-center gap-3 border-b p-3">
                <Skeleton className="h-10 w-full max-w-xs" />
                <Skeleton className="h-10 w-44" />
                <Skeleton className="ms-auto h-3 w-16" />
              </div>
            )}
            <TableRows rows={8} />
          </Card>
        </>
      );
  }
}
