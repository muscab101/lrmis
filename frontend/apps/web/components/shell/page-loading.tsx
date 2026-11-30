import { Skeleton } from "@dhulka/ui/misc";
import { useTranslations } from "next-intl";

/** The shapes pages come in; the loading outline looks like the page that is coming. */
export type PageShape = "list" | "dashboard" | "map" | "detail" | "form" | "chat" | "document" | "card" | "tiles";

/**
 * What shows while a page is still coming (a slow network or a slow page): the shimmering outline of that kind of page,
 * instead of a blank screen or a page that looks stuck. "Loading…" is said to screen readers only.
 * `fullScreen` shows a small shimmering box in the middle (before any menu is drawn, e.g. right after signing in).
 */
export function PageLoading({ shape = "list", fullScreen = false }: { shape?: PageShape; fullScreen?: boolean }) {
  const t = useTranslations("common");
  // Heard by screen readers; nothing written on screen.
  const label = <span className="sr-only">{t("loading")}</span>;
  if (fullScreen) {
    return (
      <div role="status" aria-live="polite" className="grid min-h-dvh place-items-center p-6">
        {label}
        <div className="w-full max-w-sm space-y-3">
          <Skeleton className="mx-auto size-12 rounded-xl" />
          <Skeleton className="mx-auto h-4 w-40" />
          <Skeleton className="mx-auto h-3 w-56" />
        </div>
      </div>
    );
  }
  return (
    <div role="status" aria-live="polite" aria-busy="true" className="space-y-5">
      {shape !== "card" && shape !== "document" && <Title />}
      {shape !== "map" && shape !== "chat" && label}
      <Body shape={shape} label={label} />
    </div>
  );
}

/** The page title and its line under it. */
function Title() {
  return (
    <div className="space-y-2">
      <Skeleton className="h-7 w-56" />
      <Skeleton className="h-4 w-80 max-w-full" />
    </div>
  );
}

const Rows = ({ n, className = "h-10" }: { n: number; className?: string }) =>
  Array.from({ length: n }, (_, i) => <Skeleton key={i} className={`${className} w-full`} />);

/** A label with its box, as on a form or a detail card. */
const FieldRows = ({ n }: { n: number }) =>
  Array.from({ length: n }, (_, i) => (
    <div key={i} className="space-y-1.5">
      <Skeleton className="h-3.5 w-28" />
      <Skeleton className="h-9 w-full" />
    </div>
  ));

function Body({ shape, label }: { shape: PageShape; label: React.ReactNode }) {
  switch (shape) {
    // Number cards across the top, two charts, then a list.
    case "dashboard":
      return (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="space-y-2 rounded-xl border p-4">
                <Skeleton className="h-3.5 w-24" />
                <Skeleton className="h-8 w-32" />
                <Skeleton className="h-3 w-20" />
              </div>
            ))}
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Skeleton className="h-64 rounded-xl" />
            <Skeleton className="h-64 rounded-xl" />
          </div>
          <div className="space-y-3 rounded-xl border p-4">
            <Rows n={4} />
          </div>
        </>
      );
    // The map fills the page; the spinner sits in its middle.
    case "map":
      return (
        <div className="relative">
          <Skeleton className="h-[calc(100dvh-14rem)] min-h-[420px] w-full rounded-xl" />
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
            <Skeleton className="h-8 w-32" />
          </div>
          <div className="grid gap-4 lg:grid-cols-[1fr_minmax(0,22rem)]">
            <div className="grid gap-4 rounded-xl border p-4 sm:grid-cols-2">
              {Array.from({ length: 8 }, (_, i) => (
                <div key={i} className="space-y-1.5">
                  <Skeleton className="h-3.5 w-24" />
                  <Skeleton className="h-5 w-40 max-w-full" />
                </div>
              ))}
            </div>
            <Skeleton className="h-72 rounded-xl" />
          </div>
          <div className="space-y-3 rounded-xl border p-4">
            <Skeleton className="h-5 w-40" />
            <Rows n={3} />
          </div>
        </>
      );
    // Labels and boxes, then the save button.
    case "form":
      return (
        <div className="max-w-3xl space-y-4 rounded-xl border p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <FieldRows n={6} />
          </div>
          <Skeleton className="h-24 w-full" />
          <div className="flex justify-end gap-2">
            <Skeleton className="h-9 w-24" />
            <Skeleton className="h-9 w-28" />
          </div>
        </div>
      );
    // Conversations on the left, messages and the box to write in on the right.
    case "chat":
      return (
        <div className="grid h-[calc(100dvh-14rem)] min-h-[420px] gap-4 md:grid-cols-[18rem_1fr]">
          <div className="hidden space-y-3 rounded-xl border p-3 md:block">
            {Array.from({ length: 7 }, (_, i) => (
              <div key={i} className="flex items-center gap-3">
                <Skeleton className="size-9 shrink-0 rounded-full" />
                <div className="w-full space-y-1.5">
                  <Skeleton className="h-3.5 w-28" />
                  <Skeleton className="h-3 w-40 max-w-full" />
                </div>
              </div>
            ))}
          </div>
          <div className="flex flex-col gap-3 rounded-xl border p-4">
            {label}
            <Skeleton className="h-12 w-2/3 rounded-2xl" />
            <Skeleton className="ms-auto h-10 w-1/2 rounded-2xl" />
            <Skeleton className="h-16 w-3/5 rounded-2xl" />
            <Skeleton className="ms-auto h-10 w-2/5 rounded-2xl" />
            <Skeleton className="mt-auto h-11 w-full" />
          </div>
        </div>
      );
    // A printed sheet (certificate, card, receipt) in the middle.
    case "document":
      return (
        <div className="grid place-items-center py-6">
          <div className="w-full max-w-2xl space-y-4 rounded-md border bg-white/40 p-8 dark:bg-white/5">
            <Skeleton className="mx-auto h-10 w-56" />
            <Skeleton className="mx-auto h-4 w-72 max-w-full" />
            <div className="space-y-3 pt-4">
              <Rows n={6} className="h-5" />
            </div>
            <div className="flex justify-between pt-6">
              <Skeleton className="size-20" />
              <Skeleton className="h-10 w-40" />
            </div>
          </div>
        </div>
      );
    // A small card in the middle: sign in, codes, passwords.
    case "card":
      return (
        <div className="mx-auto w-full max-w-sm space-y-4 rounded-xl border p-6">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-4 w-full" />
          <FieldRows n={2} />
          <Skeleton className="h-10 w-full" />
        </div>
      );
    // Big buttons or cards to choose from (the citizen portal).
    case "tiles":
      return (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="space-y-3 rounded-xl border p-5">
              <Skeleton className="size-10 rounded-lg" />
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-4 w-full" />
            </div>
          ))}
        </div>
      );
    // A search bar and table rows.
    default:
      return (
        <div className="space-y-3 rounded-xl border p-4">
          <div className="flex gap-3">
            <Skeleton className="h-9 w-64 max-w-full" />
            <Skeleton className="h-9 w-32" />
          </div>
          <Rows n={8} />
        </div>
      );
  }
}
