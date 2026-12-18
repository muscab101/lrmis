import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the survey tabs, then the zones table. */
export default function Loading() {
  return <PageLoading tabs={6} cols="- md - lg lg xl -" />;
}
