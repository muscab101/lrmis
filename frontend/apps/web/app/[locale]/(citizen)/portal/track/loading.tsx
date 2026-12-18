import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: a card for each house. */
export default function Loading() {
  return <PageLoading shape="tiles" grid="gap-3 sm:grid-cols-2" />;
}
