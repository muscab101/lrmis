import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the hours beside the work done. */
export default function Loading() {
  return (
    <PageLoading
      shape="cards"
      headFields={1}
      grid="lg:grid-cols-[19rem_1fr]"
      items={["list", "list"]}
    />
  );
}
