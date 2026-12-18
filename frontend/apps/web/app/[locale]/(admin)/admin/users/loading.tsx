import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the buttons, the account numbers, then the search strip and the table. */
export default function Loading() {
  return <PageLoading actions={2} headChips={3} />;
}
