import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the tabs, then the search strip and the table. */
export default function Loading() {
  return <PageLoading tabs={3} strip={["w-full max-w-sm"]} cols="- - - md md - -" />;
}
