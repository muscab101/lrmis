import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the Users page (this page opens it). */
export default function Loading() {
  return (
    <PageLoading
      actions={2}
      headChips={3}
      strip={["w-full max-w-xs", "w-40", "w-56", "ms-auto h-3 w-16"]}
      phoneList
      cols="- - - - - -"
    />
  );
}
