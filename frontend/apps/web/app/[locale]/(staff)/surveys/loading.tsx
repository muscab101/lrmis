import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the survey tabs, then the table. */
export default function Loading() {
  return <PageLoading tabs={4} />;
}
