import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the import numbers, the steps beside the open step. */
export default function Loading() {
  return (
    <PageLoading
      shape="cards"
      back
      chips={8}
      chipBoxes
      chipGrid="lg:grid-cols-8"
      grid="lg:grid-cols-[15rem_minmax(0,1fr)]"
      items={["steps", "list"]}
    />
  );
}
