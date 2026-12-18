import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the building numbers, then its flats or houses. */
export default function Loading() {
  return <PageLoading headChips={4} strip={false} />;
}
