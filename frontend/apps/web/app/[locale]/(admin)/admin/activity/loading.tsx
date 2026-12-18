import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the filters in the header, then the table. */
export default function Loading() {
  return <PageLoading headFields={2} strip={false} />;
}
