import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the import numbers, the steps beside the rows. */
export default function Loading() {
  return (
    <PageLoading
      shape="cards"
      chips={8}
      grid="lg:grid-cols-[15rem_minmax(0,1fr)]"
      items={["list", "table"]}
    />
  );
}
