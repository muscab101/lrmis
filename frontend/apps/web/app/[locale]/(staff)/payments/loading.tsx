import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the payment tabs, five numbers, then the search strip and the table. */
export default function Loading() {
  return <PageLoading tabs={5} chips={5} />;
}
