import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the filter tabs, then the table. */
export default function Loading() {
  return <PageLoading tabs={3} cols="- - - - - xl -" />;
}
