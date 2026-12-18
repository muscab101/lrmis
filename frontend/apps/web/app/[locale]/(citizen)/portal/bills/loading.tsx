import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the three totals, then the bills. */
export default function Loading() {
  return <PageLoading headChips={3} strip={false} />;
}
