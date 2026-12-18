import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the tabs, three numbers, then the search strip and the table. */
export default function Loading() {
  return <PageLoading tabs={3} chips={3} />;
}
