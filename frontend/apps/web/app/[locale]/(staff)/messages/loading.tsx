import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the new-message button, the tabs, then the search strip and the table. */
export default function Loading() {
  return <PageLoading actions={1} tabs={4} />;
}
