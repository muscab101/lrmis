import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the three numbers, the kind switch, then the list. */
export default function Loading() {
  return <PageLoading headChips={3} segs={4} />;
}
