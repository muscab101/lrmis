import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the transfer tabs and numbers, then the search strip and the table. */
export default function Loading() {
  return (
    <PageLoading
      tabs={2}
      headChips={4}
      strip={["w-full sm:w-80", "h-9 w-24"]}
      cols="- - - - - - - - - - -"
    />
  );
}
