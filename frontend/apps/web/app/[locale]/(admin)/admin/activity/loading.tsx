import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the live button and the day, then the table. */
export default function Loading() {
  return <PageLoading headFields={["h-8 w-24", "w-44"]} cols="- - - - - - -" />;
}
