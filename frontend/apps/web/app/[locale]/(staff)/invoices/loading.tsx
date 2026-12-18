import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the paid/owing bar, then the search strip and the table. */
export default function Loading() {
  return <PageLoading bar strip={["w-full sm:w-80", "h-9 w-24"]} cols="- - - - - - - - - - -" />;
}
