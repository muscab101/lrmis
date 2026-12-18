import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the add button, then the table. */
export default function Loading() {
  return <PageLoading actions={1} cols="- - - md sm -" />;
}
