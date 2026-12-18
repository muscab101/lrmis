import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the batch numbers, then the bills table. */
export default function Loading() {
  return <PageLoading actions={1} headChips={3} strip={false} />;
}
