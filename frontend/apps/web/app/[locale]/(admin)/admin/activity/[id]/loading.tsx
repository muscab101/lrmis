import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the day summary, then the pages opened. */
export default function Loading() {
  return <PageLoading shape="cards" headFields={1} items={["facts", "table"]} />;
}
