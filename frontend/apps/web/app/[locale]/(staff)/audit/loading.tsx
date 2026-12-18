import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the filters in the header, then the table. */
export default function Loading() {
  return <PageLoading headFields={["w-44", "w-36", "w-64", "h-9 w-20"]} cols="- - - - - -" />;
}
