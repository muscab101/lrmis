import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the top bar, then a card for each notice. */
export default function Loading() {
  return <PageLoading shape="public" kind="notices" />;
}
