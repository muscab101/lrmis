import { Card, CardContent, CardHeader } from "@dhulka/ui/card";
import { cn } from "@dhulka/ui/lib/cn";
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
  | "map"
  | "form"
  | "chat"
  | "document"
  | "card"
  | "assistant"
  | "public"
  | "portal"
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
  /** The "back to …" link above the header. */
  back?: boolean;
  /** A small line above the title (the page it belongs to). */
  eyebrow?: boolean;
  /** The line under the title (default: shown). */
  desc?: boolean;
  /** Buttons at the right of the title. */
  actions?: number;
  /** Tabs under the title (inside the header), in one line that scrolls sideways on a phone. */
  tabs?: number;
  /** The tabs go onto a second line on a phone instead of scrolling. */
  wrapTabs?: boolean;
  /** Small buttons under the title (Billing runs). */
  headButtons?: number;
  /** Number chips inside the header (under the title). */
  headChips?: number;
  /** Filter boxes inside the header: each one's width, e.g. ["w-44", "w-36", "w-20"]. */
  headFields?: string[];
  /** The coloured paid/owing bar in the header (Invoices). */
  bar?: boolean;
  /** A row of number chips under the header. */
  chips?: number;
  /** The chips' grid, with the page's own columns per screen size. */
  chipGrid?: string;
  /** The chips are boxes with a border (accounting import). */
  chipBoxes?: boolean;
  /** Tabs under the header, with their own line (Demolished, Locations). */
  tabsBelow?: number;
  /** A small switch of choices above the table (Applications). */
  segs?: number;
  /** A card with a form above the table, its boxes' widths (find a plot, upload a file, assign zones). */
  topCard?: string[];
  /** That card has a title line (default: yes). */
  topTitle?: boolean;
  /** Boxes standing between the header and the table (Billing runs: the place filter). */
  filters?: string[];
  /** The search/filter strip at the top of the table card: each thing's width (and height, if not 40px). */
  strip?: string[];
  /**
   * The table's columns, each with the screen size it shows from, as on the page: "-" always, or sm/md/lg/xl
   * (TableHead's "hidden md:table-cell" = "md"). E.g. "lg - sm md -".
   */
  cols?: string;
  /** "lines": rows with an icon and two lines instead of a table. "bills": a card for each row. */
  rows?: "table" | "lines" | "bills";
  /** On a phone the table becomes a plain list (Users). */
  phoneList?: boolean;
  /** "cards": the grid's columns, e.g. "md:grid-cols-2" or "lg:grid-cols-[1fr_1.2fr]". */
  grid?: string;
  /**
   * "cards": the cards in order, each "kind", "kind:2" (the full width) or "kind:1:columns" for a table. "a+b" puts two
   * cards under each other in one place. Kinds: facts, plain (facts without a title line), figures, map, editor (a tall
   * map), sheet, table, rows (a table without a title line), list, steps, form, box, progress, price, check.
   */
  items?: string[];
  /** The whole page's width when the page sits in a narrow column, e.g. "mx-auto max-w-xl". */
  width?: string;
  /** "form": a narrow card beside the form (e.g. what will happen). */
  side?: boolean;
  /** "form": one card for each number, with that many boxes in it (default: one card with six). */
  forms?: number[];
  /** "card": how many boxes the sign-in form has. */
  fields?: number;
  /** "public": what is under the title. */
  kind?: "verify" | "result" | "pay" | "notices";
};

/** Shapes that draw their own top, not the page header. */
const OWN_TOP: PageShape[] = ["card", "document", "home", "map", "chat", "public", "portal"];

export function PageLoading({ shape = "list", ...parts }: { shape?: PageShape } & ListParts) {
  const t = useTranslations("common");
  // Heard by screen readers; nothing written on screen.
  const label = <span className="sr-only">{t("loading")}</span>;
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className={shape === "document" ? undefined : parts.width}
    >
      {parts.back && <Skeleton className="mb-3 h-5 w-36" />}
      {!OWN_TOP.includes(shape) && <Title parts={parts} />}
      {label}
      <Body shape={shape} parts={parts} />
    </div>
  );
}

/** The page header: the same spacing and line under it as PageHeader, a title the height of its heading. */
function Title({ parts }: { parts: ListParts }) {
  return (
    <div className="mb-5 space-y-4 border-b pb-5 sm:mb-7 sm:space-y-5 sm:pb-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0 space-y-1.5">
          {parts.eyebrow && <Skeleton className="h-4 w-28" />}
          <Skeleton className="h-[27px] w-56 max-w-full sm:h-8" />
          {parts.desc !== false && <Skeleton className="h-5 w-80 max-w-full" />}
        </div>
        {!!parts.actions && (
          <div className="flex flex-wrap items-center gap-2">
            {Array.from({ length: parts.actions }, (_, i) => (
              <Skeleton key={i} className="h-9 w-28" />
            ))}
          </div>
        )}
      </div>
      {!!parts.tabs && <Tabs n={parts.tabs} wrap={parts.wrapTabs} />}
      {!!parts.headButtons && (
        <div className="flex flex-wrap gap-2">
          {Array.from({ length: parts.headButtons }, (_, i) => (
            <Skeleton key={i} className="h-8 w-36" />
          ))}
        </div>
      )}
      {!!parts.headChips && (
        <Chips n={parts.headChips} className="flex flex-wrap gap-x-10 gap-y-4" />
      )}
      {parts.headFields && <Boxes widths={parts.headFields} className="flex flex-wrap gap-2" />}
      {parts.bar && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} className="h-5 w-28" />
            ))}
          </div>
          <Skeleton className="h-1.5 max-w-xl rounded-full" />
        </div>
      )}
    </div>
  );
}

/** Boxes in a row (search, choices, dates, buttons), 40px high unless the width says otherwise. */
function Boxes({ widths, className }: { widths: string[]; className: string }) {
  return (
    <div className={className}>
      {widths.map((w, i) => (
        <Skeleton key={i} className={cn("h-10", w)} />
      ))}
    </div>
  );
}

/** Tabs as tabClass draws them: names 36px high, 20px apart. */
function Tabs({ n, className, wrap }: { n: number; className?: string; wrap?: boolean }) {
  return (
    <div className={cn("flex gap-5", wrap ? "flex-wrap" : "overflow-hidden", className)}>
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="flex h-9 shrink-0 items-center px-1 pb-1.5">
          <Skeleton className={`h-4 ${["w-28", "w-24", "w-20", "w-32", "w-24"][i % 5]}`} />
        </div>
      ))}
    </div>
  );
}

/** KpiChip: the thin bar at the start, a small caps label, the big number. */
function Chips({ n, className, boxes }: { n: number; className: string; boxes?: boolean }) {
  return (
    <div className={className}>
      {Array.from({ length: n }, (_, i) => (
        <div
          key={i}
          className={
            boxes
              ? "space-y-2 rounded-lg border p-3"
              : "before:bg-foreground/10 relative min-w-32 space-y-2 ps-3 before:absolute before:inset-y-0.5 before:start-0 before:w-0.5"
          }
        >
          <Skeleton className="h-3 w-20 max-w-full" />
          <Skeleton className="h-6 w-24 max-w-full" />
        </div>
      ))}
    </div>
  );
}

/** From which screen size a column shows, as TableHead's "hidden md:table-cell". */
const FROM: Record<string, string> = {
  sm: "hidden sm:flex",
  md: "hidden md:flex",
  lg: "hidden lg:flex",
  xl: "hidden xl:flex",
};

/**
 * A table as the real one draws it: the tinted header row, then rows of the same height with lines between. The same columns
 * show at each screen size as on the page; when they don't fit (a phone), they run off the side like the real table.
 */
function TableRows({ rows, cols = "- - - - -" }: { rows: number; cols?: string }) {
  const widths = ["w-24", "w-32", "w-20", "w-28", "w-16", "w-24"];
  const list = cols.split(" ");
  const line = (r: number, bar: string) =>
    list.map((from, i) => (
      <div
        key={i}
        className={cn(
          "flex min-w-24 flex-1 items-center px-3",
          FROM[from],
          list.length > 1 && i === list.length - 1 && "justify-end",
        )}
      >
        <Skeleton className={`${bar} ${widths[(i + r) % widths.length]} max-w-full`} />
      </div>
    ));
  return (
    <div className="overflow-hidden">
      <div className="bg-primary/[0.07] dark:bg-primary/[0.05] border-foreground/10 flex h-10 border-b">
        {line(0, "h-3")}
      </div>
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} className="border-foreground/[0.07] flex h-[41px] border-b last:border-0">
          {line(r, "h-4")}
        </div>
      ))}
    </div>
  );
}

/** Rows with an icon, two lines and a button (the approval list, a table as a list on a phone). */
function IconLines({ n }: { n: number }) {
  return (
    <ul className="divide-y">
      {Array.from({ length: n }, (_, i) => (
        <li key={i} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
          <Skeleton className="size-8 shrink-0 rounded-full" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <Skeleton className="h-4 w-48 max-w-full" />
            <Skeleton className="h-3 w-64 max-w-full" />
          </div>
          <Skeleton className="hidden h-3 w-16 sm:block" />
          <Skeleton className="h-8 w-20" />
        </li>
      ))}
    </ul>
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

/** A card's title line with the border under it (CardHeader). */
const Heading = ({ line }: { line?: boolean }) => (
  <CardHeader>
    <Skeleton className="h-[19px] w-40 max-w-full" />
    {line && <Skeleton className="h-4 w-64 max-w-full" />}
  </CardHeader>
);

/** The form card(s): fields in two columns (one on a phone), then the buttons. */
function FormCards({ forms = [6], className }: { forms?: number[]; className?: string }) {
  return (
    <div className={cn("space-y-6", className)}>
      {forms.map((n, i) => (
        <Card key={i}>
          {forms.length > 1 && <Heading />}
          <CardContent className="space-y-4">
            <div className="grid gap-4 *:min-w-0 sm:grid-cols-2">
              <FieldRows n={n} />
            </div>
            {i === forms.length - 1 && (
              <div className="flex justify-end gap-2">
                <Skeleton className="h-9 w-24" />
                <Skeleton className="h-9 w-28" />
              </div>
            )}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

/** Label and value on one line, as a record's details are written. */
const FactLines = ({ n }: { n: number }) => (
  <div className="space-y-2">
    {Array.from({ length: n }, (_, i) => (
      <div key={i} className="flex h-5 items-center gap-6">
        <Skeleton className="h-3.5 w-24 shrink-0" />
        <Skeleton className={`h-4 ${["w-40", "w-28", "w-32"][i % 3]} max-w-full`} />
      </div>
    ))}
  </div>
);

/** The certificate check: the number box with its button, then "where to find it" and "what the answer means". */
const CheckBoxes = () => (
  <>
    <div className="mt-6 flex flex-wrap gap-2">
      <Skeleton className="h-10 min-w-0 flex-1" />
      <Skeleton className="h-11 w-24" />
    </div>
    <div className="mt-10 grid gap-4 sm:grid-cols-2">
      <Skeleton className="h-48 rounded-xl" />
      <Skeleton className="h-48 rounded-xl" />
    </div>
    <Skeleton className="mt-6 h-3 w-full max-w-md" />
  </>
);

const SPAN_ALL = {
  sm: "sm:col-span-full",
  md: "md:col-span-full",
  lg: "lg:col-span-full",
  xl: "xl:col-span-full",
} as const;

/** One card of a record's page. ":2" makes it span the whole row of the grid. */
function ItemCard({ item, grid }: { item: string; grid: string }) {
  if (item.includes("+"))
    return (
      <div className="space-y-5">
        {item.split("+").map((x, i) => (
          <ItemCard key={i} item={x} grid={grid} />
        ))}
      </div>
    );
  const [kind, span, cols] = item.split(":");
  const bp = (grid.match(/(?:^| )(sm|md|lg|xl):/)?.[1] ?? "md") as keyof typeof SPAN_ALL;
  const wide = span === "2" ? SPAN_ALL[bp] : "";
  switch (kind) {
    case "map":
      return <Skeleton className={`h-72 rounded-lg ${wide}`} />;
    case "editor":
      return <Skeleton className={`h-[60vh] min-h-[420px] rounded-lg ${wide}`} />;
    // A certificate in its frame: wider than a phone, so it fills the frame there.
    case "sheet":
      return (
        <div
          className={`overflow-hidden rounded-lg border bg-neutral-100 p-4 dark:bg-neutral-900 ${wide}`}
        >
          <Skeleton className="mx-auto h-[297mm] w-full max-w-[210mm] rounded-none" />
        </div>
      );
    case "figures":
      return (
        <Card className={wide}>
          <div className="grid grid-cols-2 *:min-w-0 sm:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="space-y-2 p-4">
                <Skeleton className="h-3 w-16" />
                <Skeleton className="h-6 w-24 max-w-full" />
              </div>
            ))}
          </div>
        </Card>
      );
    case "table":
      return (
        <Card className={`overflow-hidden ${wide}`}>
          <Heading />
          <TableRows rows={5} cols={cols} />
        </Card>
      );
    case "rows":
      return (
        <Card className={`overflow-hidden ${wide}`}>
          <TableRows rows={8} cols={cols} />
        </Card>
      );
    // A zone's count: the big number, three chips, then the bar.
    case "progress":
      return (
        <Card className={wide}>
          <CardContent className="pt-5">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="space-y-1.5">
                <Skeleton className="h-3 w-16" />
                <Skeleton className="h-9 w-32" />
              </div>
              <Chips n={3} className="flex flex-wrap gap-6" />
            </div>
            <Skeleton className="mt-4 h-2.5 w-full rounded-full" />
          </CardContent>
        </Card>
      );
    // The price check: four boxes beside the sums.
    case "price":
      return (
        <Card className={`overflow-hidden ${wide}`}>
          <div className="grid gap-6 p-4 *:min-w-0 md:grid-cols-[minmax(0,1fr)_18rem]">
            <div className="grid content-start gap-4 *:min-w-0 sm:grid-cols-2">
              <FieldRows n={4} />
            </div>
            <Skeleton className="h-52 rounded-lg" />
          </div>
        </Card>
      );
    // Check a certificate: the number box with its button, then the two help boxes.
    case "check":
      return (
        <Card className={wide}>
          <CardContent>
            <CheckBoxes />
          </CardContent>
        </Card>
      );
    case "list":
      return (
        <Card className={wide}>
          <Heading />
          <CardContent>
            <ListLines n={5} />
          </CardContent>
        </Card>
      );
    case "steps":
      return (
        <div className={`space-y-1 ${wide}`}>
          {Array.from({ length: 12 }, (_, i) => (
            <div key={i} className="flex items-center gap-2.5 px-2.5 py-2">
              <Skeleton className="size-6 shrink-0 rounded-full" />
              <Skeleton className="h-4 w-32" />
            </div>
          ))}
        </div>
      );
    case "form":
      return <FormCards className={wide} />;
    // A picture box, two fields and the buttons (signature and stamp).
    case "box":
      return (
        <Card className={wide}>
          <Heading line />
          <CardContent className="space-y-4">
            <Skeleton className="h-36 w-full" />
            <div className="grid gap-3 *:min-w-0 sm:grid-cols-2">
              <FieldRows n={2} />
            </div>
            <Skeleton className="h-9 w-32" />
          </CardContent>
        </Card>
      );
    default:
      return (
        <Card className={wide}>
          {kind !== "plain" && <Heading />}
          <CardContent>
            <FactLines n={7} />
          </CardContent>
        </Card>
      );
  }
}

function Body({ shape, parts }: { shape: PageShape; parts: ListParts }) {
  switch (shape) {
    // Reports: Report Types beside Report Parameters (fields, then Generate Report), the results card under them.
    case "reports":
      return (
        <div className="space-y-4">
          <div className="grid gap-4 *:min-w-0 lg:grid-cols-[18rem_1fr]">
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
                <div className="grid gap-3 *:min-w-0 sm:grid-cols-2 lg:grid-cols-3">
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
        </div>
      );
    // Incomplete: "My work" — six job cards (icon, name, "n waiting" pill, lines with a number), then the
    // "Yet to register by neighbourhood" card with its four big totals. Same classes as MyWork and the page.
    case "incomplete":
      return (
        <div className="space-y-8">
          <div className="grid gap-4 *:min-w-0 sm:grid-cols-2 xl:grid-cols-4">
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
          <div className="grid items-start gap-5 *:min-w-0 lg:grid-cols-2">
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
                        <Skeleton
                          className={`h-4 ${["w-36", "w-44", "w-40"][j % 3]} max-w-[60%]`}
                        />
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
    // The map fills the whole page under the top bar, with its search box and buttons on it.
    case "map":
      return (
        <div className="relative -mx-3 -my-5 h-[calc(100dvh-4rem)] overflow-hidden sm:-mx-6 sm:-my-8 lg:-mx-10">
          <Skeleton className="absolute inset-0 rounded-none" />
          <div className="bg-card-solid absolute start-3 top-3 h-10 w-[min(360px,calc(100%-5rem))] rounded-md border" />
          <div className="absolute end-3 top-3 flex flex-col gap-2">
            {Array.from({ length: 3 }, (_, i) => (
              <div key={i} className="bg-card-solid size-9 rounded-md border" />
            ))}
          </div>
        </div>
      );
    // Labels and boxes, then the save button (a narrow card beside it on some pages).
    case "form":
      if (parts.side)
        return (
          <div className="grid gap-5 *:min-w-0 lg:grid-cols-[1fr_18rem]">
            <FormCards forms={parts.forms} />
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
      return <FormCards forms={parts.forms} />;
    // The staff home: its own greeting header (no line under it), four number cards, then the chart and the latest
    // applications on the left with three small panels on the right.
    case "home":
      return (
        <div className="space-y-5">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <Skeleton className="h-8 w-56 max-w-full" />
              <Skeleton className="mt-1 h-5 w-28" />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Skeleton className="h-[34px] w-56 rounded-lg" />
              <Skeleton className="h-8 w-24" />
            </div>
          </div>
          <StatCards n={4} className="grid gap-4 *:min-w-0 sm:grid-cols-2 xl:grid-cols-4" />
          <div className="grid gap-5 *:min-w-0 xl:grid-cols-3">
            <div className="space-y-5 xl:col-span-2">
              <Panel>
                <div className="space-y-4">
                  <div className="flex flex-wrap gap-x-8 gap-y-2">
                    <Skeleton className="h-5 w-32" />
                    <Skeleton className="h-5 w-36" />
                  </div>
                  <Skeleton className="h-56 w-full" />
                  <div className="space-y-3 border-t pt-4">
                    <Skeleton className="h-3 w-28" />
                    <ListLines n={3} />
                  </div>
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
              <Panel>
                <Skeleton className="h-4 w-full" />
                <Skeleton className="mt-4 h-9 w-32" />
              </Panel>
            </div>
          </div>
        </div>
      );
    // Accounting (Overview tab): the dates, four number cards, the chart beside a side card, then three cards.
    case "overview":
      return (
        <div className="space-y-4">
          <div className="flex flex-wrap items-end gap-2">
            {["w-36", "w-36"].map((w, i) => (
              <div key={i} className="space-y-1">
                <Skeleton className="h-4 w-10" />
                <Skeleton className={`h-10 ${w}`} />
              </div>
            ))}
            {Array.from({ length: 3 }, (_, i) => (
              <Skeleton key={i} className="h-[26px] w-24 rounded-full" />
            ))}
          </div>
          <StatCards n={4} className="grid gap-3 *:min-w-0 sm:grid-cols-2 xl:grid-cols-4" />
          <div className="grid gap-4 *:min-w-0 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <Panel>
              <Skeleton className="h-64 w-full" />
            </Panel>
            <Panel>
              <ListLines n={6} />
            </Panel>
          </div>
          <div className="grid gap-4 *:min-w-0 lg:grid-cols-3">
            {Array.from({ length: 3 }, (_, i) => (
              <Panel key={i}>
                <ListLines n={4} />
              </Panel>
            ))}
          </div>
        </div>
      );
    // Collections (Dashboard tab): three money cards, the by-channel card, two cards side by side, then the tables.
    case "collections":
      return (
        <div className="space-y-5">
          <div className="grid gap-5 *:min-w-0 sm:grid-cols-3">
            {Array.from({ length: 3 }, (_, i) => (
              <Card key={i}>
                <CardContent className="space-y-3 pt-5">
                  <Skeleton className="h-5 w-28" />
                  <Skeleton className="h-9 w-36 max-w-full" />
                  <Skeleton className="h-1.5 w-full rounded-full" />
                  <Skeleton className="h-3 w-full" />
                </CardContent>
              </Card>
            ))}
          </div>
          <Card>
            <CardHeader className="flex flex-row items-start justify-between gap-4">
              <Skeleton className="h-[19px] w-40" />
              <Skeleton className="h-10 w-28" />
            </CardHeader>
            <CardContent className="space-y-4">
              <Skeleton className="h-2 w-full rounded-full" />
              <div className="grid gap-x-8 *:min-w-0 sm:grid-cols-2 lg:grid-cols-3">
                {Array.from({ length: 6 }, (_, i) => (
                  <div key={i} className="flex h-[53px] items-center justify-between gap-3">
                    <Skeleton className="h-4 w-28" />
                    <Skeleton className="h-4 w-16" />
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
          <div className="grid gap-5 *:min-w-0 lg:grid-cols-2">
            <ItemCard item="list" grid="" />
            <ItemCard item="list" grid="" />
          </div>
          <ItemCard item="table:1:- - - -" grid="" />
        </div>
      );
    // One record's page: its cards in that page's grid (facts, a map, tables, lists, a form).
    case "cards":
      return (
        <>
          {!!parts.chips && (
            <Chips
              n={parts.chips}
              boxes={parts.chipBoxes}
              className={cn("mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4", parts.chipGrid)}
            />
          )}
          {!!parts.tabsBelow && <Tabs n={parts.tabsBelow} className="mb-5 border-b" />}
          <div className={cn("grid gap-5 *:min-w-0", parts.grid)}>
            {(parts.items ?? ["facts", "table:2"]).map((item, i) => (
              <ItemCard key={i} item={item} grid={parts.grid ?? ""} />
            ))}
          </div>
        </>
      );
    // Office chat: the whole page under the top bar. The chats fill a phone; from tablets up the open chat is beside them.
    case "chat":
      return (
        <div className="bg-card -mx-3 -my-5 flex h-[calc(100dvh-4rem)] overflow-hidden border-y sm:-mx-6 sm:-my-8 lg:-mx-10">
          <div className="flex w-full shrink-0 flex-col border-e md:w-80">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b p-3">
              <Skeleton className="h-5 w-20" />
              <div className="flex gap-1">
                <Skeleton className="h-8 w-24" />
                <Skeleton className="h-8 w-24" />
              </div>
              <Skeleton className="h-3 w-56 max-w-full" />
            </div>
            <div className="divide-y">
              {Array.from({ length: 8 }, (_, i) => (
                <div key={i} className="flex items-center gap-3 px-3 py-2.5">
                  <Skeleton className="size-10 shrink-0 rounded-full" />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <Skeleton className="h-4 w-32" />
                    <Skeleton className="h-3 w-44 max-w-full" />
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="hidden flex-1 md:block" />
        </div>
      );
    // The assistant: earlier questions beside it (a button on a phone), four ready questions, the box to ask in.
    case "assistant":
      return (
        <div className="bg-card grid min-h-[60vh] overflow-hidden rounded-xl border md:grid-cols-[15rem_1fr]">
          <div className="hidden space-y-4 border-e p-3 md:block">
            <Skeleton className="h-8 w-full" />
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} className="h-4 w-40" />
            ))}
          </div>
          <div className="flex min-w-0 flex-col">
            <div className="flex items-center justify-between gap-2 border-b px-3 py-2 md:hidden">
              <Skeleton className="h-8 w-24" />
              <Skeleton className="h-8 w-24" />
            </div>
            <div className="flex-1 p-5">
              <div className="mx-auto max-w-xl py-8">
                <Skeleton className="mx-auto mb-3 size-8 rounded" />
                <Skeleton className="mx-auto h-6 w-44" />
                <Skeleton className="mx-auto mt-2 h-4 w-72 max-w-full" />
                <div className="mt-5 grid gap-2 sm:grid-cols-2">
                  {Array.from({ length: 4 }, (_, i) => (
                    <Skeleton key={i} className="h-[46px] rounded-lg" />
                  ))}
                </div>
              </div>
            </div>
            <div className="space-y-2 border-t p-3">
              <div className="flex items-end gap-2">
                <Skeleton className="h-[62px] flex-1" />
                <Skeleton className="h-9 w-20" />
              </div>
              <Skeleton className="h-3 w-64 max-w-full" />
            </div>
          </div>
        </div>
      );
    // The citizen's first page: the welcome card with four numbers, then their houses.
    case "portal":
      return (
        <div className="space-y-6">
          <Card className="p-5">
            <div className="flex flex-wrap items-center gap-4">
              <Skeleton className="size-14 shrink-0 rounded-full" />
              <div className="space-y-1.5">
                <Skeleton className="h-6 w-48" />
                <Skeleton className="h-4 w-32" />
              </div>
            </div>
            <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {Array.from({ length: 4 }, (_, i) => (
                <Skeleton key={i} className="h-[70px] rounded-lg" />
              ))}
            </div>
          </Card>
          <div className="space-y-3">
            <Skeleton className="h-6 w-36" />
            <div className="grid gap-4 *:min-w-0 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 3 }, (_, i) => (
                <Card key={i}>
                  <CardContent className="space-y-3 pt-5">
                    <Skeleton className="h-5 w-24" />
                    <Skeleton className="h-4 w-40 max-w-full" />
                    <Skeleton className="h-7 w-28" />
                    <Skeleton className="h-9 w-full" />
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        </div>
      );
    case "public":
      return <PublicPage kind={parts.kind ?? "verify"} />;
    // A printed sheet (certificate, card, receipt) in the middle.
    case "document":
      return (
        <div className="grid place-items-center py-6">
          <div
            className={cn(
              "w-full max-w-[210mm] space-y-4 rounded-md border bg-white/40 p-6 sm:p-8 dark:bg-white/5",
              parts.width,
            )}
          >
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
            <FieldRows n={parts.fields ?? 2} />
            <Skeleton className="h-12 w-full rounded-[10px]" />
          </div>
        </section>
      );
    // Big buttons or cards to choose from (the citizen portal).
    case "tiles":
      return (
        <div className={cn("grid gap-4", parts.grid ?? "sm:grid-cols-2 lg:grid-cols-3")}>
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
    // The cashier desk: the shift line and the find box beside today's receipts, then everything still to collect.
    case "split":
      return (
        <>
          <div className="grid gap-5 *:min-w-0 lg:grid-cols-[1.3fr_1fr]">
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <Skeleton className="h-5 w-56 max-w-full" />
                <Skeleton className="h-8 w-24" />
              </div>
              <Card>
                <CardContent className="pt-5">
                  <div className="flex items-end gap-2">
                    <div className="grid flex-1 gap-1.5">
                      <Skeleton className="h-4 w-28" />
                      <Skeleton className="h-10 w-full" />
                    </div>
                    <Skeleton className="h-9 w-20" />
                  </div>
                </CardContent>
              </Card>
            </div>
            <Card className="h-fit overflow-hidden">
              <TableRows rows={5} cols="- - -" />
            </Card>
          </div>
          <Card className="mt-5 overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b p-4">
              <div className="space-y-1.5">
                <Skeleton className="h-5 w-32" />
                <Skeleton className="h-3 w-56 max-w-full" />
              </div>
              <Skeleton className="h-5 w-40" />
            </div>
            <TableRows rows={6} cols="- md md sm - lg - -" />
          </Card>
        </>
      );
    // A list page: what sits above the table on that page, then the card with its search strip and the table.
    default:
      return (
        <>
          {!!parts.chips && (
            <Chips
              n={parts.chips}
              className={cn("mb-5 grid gap-3 sm:grid-cols-3", parts.chipGrid)}
            />
          )}
          {parts.filters && (
            <Boxes widths={parts.filters} className="mb-4 flex flex-wrap items-end gap-2" />
          )}
          {!!parts.tabsBelow && <Tabs n={parts.tabsBelow} className="mb-5 border-b" />}
          {!!parts.segs && (
            <div className="bg-card mb-4 flex w-fit max-w-full flex-wrap gap-1 rounded-lg border p-0.5">
              {Array.from({ length: parts.segs }, (_, i) => (
                <Skeleton key={i} className="h-7 w-24 rounded-md" />
              ))}
            </div>
          )}
          {parts.topCard && (
            <Card className="mb-5">
              {parts.topTitle !== false && <Heading />}
              <CardContent>
                <Boxes widths={parts.topCard} className="flex flex-wrap items-end gap-3" />
              </CardContent>
            </Card>
          )}
          {parts.rows === "bills" ? (
            <div className="space-y-3">
              {Array.from({ length: 4 }, (_, i) => (
                <Card key={i}>
                  <CardContent className="flex flex-wrap items-center justify-between gap-4 pt-5">
                    <div className="flex min-w-0 items-start gap-3">
                      <Skeleton className="mt-1 size-4 shrink-0" />
                      <div className="space-y-1.5">
                        <Skeleton className="h-5 w-40 max-w-full" />
                        <Skeleton className="h-4 w-48 max-w-full" />
                        <Skeleton className="h-3 w-24" />
                      </div>
                    </div>
                    <Skeleton className="h-7 w-24" />
                  </CardContent>
                </Card>
              ))}
            </div>
          ) : (
            <Card className="overflow-hidden">
              {parts.strip && (
                <Boxes
                  widths={parts.strip}
                  className="flex flex-wrap items-center gap-3 border-b p-3"
                />
              )}
              {parts.rows === "lines" ? (
                <IconLines n={8} />
              ) : parts.phoneList ? (
                <>
                  <div className="hidden md:block">
                    <TableRows rows={8} cols={parts.cols} />
                  </div>
                  <div className="md:hidden">
                    <IconLines n={6} />
                  </div>
                </>
              ) : (
                <TableRows rows={8} cols={parts.cols} />
              )}
            </Card>
          )}
        </>
      );
  }
}

const PUBLIC_WIDTH = {
  verify: "max-w-2xl",
  result: "max-w-xl",
  pay: "max-w-xl",
  notices: "max-w-4xl",
} as const;

/** The open pages (check a certificate, pay a bill, notices): their own top bar with the name, then one column. */
function PublicPage({ kind }: { kind: keyof typeof PUBLIC_WIDTH }) {
  const width = PUBLIC_WIDTH[kind];
  return (
    <div className="bg-background min-h-dvh">
      <div className={`mx-auto flex h-20 ${width} items-center justify-between px-5`}>
        <div className="flex items-center gap-2.5">
          <Skeleton className="size-10 rounded-lg" />
          <Skeleton className="h-6 w-32" />
        </div>
        <Skeleton className="h-8 w-20" />
      </div>
      <div className={`mx-auto ${width} px-5 ${kind === "pay" ? "py-8" : "py-10"}`}>
        {kind !== "verify" && kind !== "pay" && <Skeleton className="h-4 w-32" />}
        {kind !== "result" && (
          <Skeleton className={`h-9 w-64 max-w-full ${kind === "notices" ? "mt-2" : ""}`} />
        )}
        {(kind === "verify" || kind === "notices") && (
          <Skeleton className="mt-2 h-6 w-full max-w-md" />
        )}
        {kind === "verify" && <CheckBoxes />}
        {kind === "result" && (
          <>
            <Skeleton className="mt-3 h-[88px] w-full rounded-lg" />
            <Card className="mt-5">
              <CardContent className="pt-5">
                <FactLines n={8} />
              </CardContent>
            </Card>
          </>
        )}
        {kind === "pay" && (
          <Card className="mt-6">
            <CardContent className="space-y-4 pt-5">
              <div className="flex justify-between gap-4">
                <div className="space-y-1.5">
                  <Skeleton className="h-4 w-28" />
                  <Skeleton className="h-5 w-36" />
                  <Skeleton className="h-4 w-24" />
                </div>
                <div className="flex flex-col items-end gap-1.5">
                  <Skeleton className="h-4 w-20" />
                  <Skeleton className="h-9 w-28" />
                  <Skeleton className="h-3 w-24" />
                </div>
              </div>
              <FieldRows n={2} />
              <Skeleton className="h-11 w-full" />
            </CardContent>
          </Card>
        )}
        {kind === "notices" && (
          <div className="mt-8 space-y-5">
            {Array.from({ length: 2 }, (_, i) => (
              <Card key={i}>
                <CardContent className="grid gap-5 pt-5 *:min-w-0 md:grid-cols-[1fr_16rem]">
                  <div className="space-y-2">
                    <Skeleton className="h-7 w-56 max-w-full" />
                    <Skeleton className="h-4 w-64 max-w-full" />
                    <Skeleton className="h-4 w-44" />
                    <Skeleton className="h-9 w-32" />
                  </div>
                  <Skeleton className="h-48 w-full" />
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
