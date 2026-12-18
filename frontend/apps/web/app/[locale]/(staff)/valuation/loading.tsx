import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the valuation tabs, then the table. */
export default function Loading() {
  return <PageLoading tabs={5} strip={false} />;
}
