import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the export buttons, three numbers, the tabs, then the table. */
export default function Loading() {
  return (
    <PageLoading
      actions={2}
      chips={3}
      tabsBelow={3}
      strip={["w-full sm:w-80", "h-9 w-40", "h-9 w-40", "h-9 w-36"]}
      cols="- - - - - - - -"
    />
  );
}
