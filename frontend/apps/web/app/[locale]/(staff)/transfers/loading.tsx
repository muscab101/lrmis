import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the transfer tabs, the find-a-plot card, then the list. */
export default function Loading() {
  return <PageLoading tabs={2} topCard strip={false} />;
}
