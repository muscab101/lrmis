import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the enter-totals card, then the list. */
export default function Loading() {
  return <PageLoading actions={1} topCard strip={false} />;
}
