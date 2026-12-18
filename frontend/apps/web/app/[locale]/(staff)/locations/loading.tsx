import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the level tabs, then the search strip and the table. */
export default function Loading() {
  return <PageLoading tabs={4} />;
}
