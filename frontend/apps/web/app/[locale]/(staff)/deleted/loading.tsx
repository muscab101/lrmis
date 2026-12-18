import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the kind tabs, then the table. */
export default function Loading() {
  return <PageLoading tabs={5} cols="- - md lg - -" />;
}
