import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the upload card, then the table. */
export default function Loading() {
  return <PageLoading back topCard={["w-full max-w-sm", "h-9 w-28"]} cols="- - - -" />;
}
