import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the transfer tabs and numbers, then the search strip and the table. */
export default function Loading() {
  return <PageLoading actions={1} tabs={2} headChips={4} />;
}
