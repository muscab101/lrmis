import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the level tabs, then the search strip and the table. */
export default function Loading() {
  return (
    <PageLoading
      eyebrow
      tabsBelow={6}
      strip={["w-full max-w-xs", "w-52", "h-5 w-32", "ms-auto h-3 w-16", "h-8 w-28"]}
      cols="- - - - -"
    />
  );
}
