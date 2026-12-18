import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the day picker, the hours beside the work done. */
export default function Loading() {
  return (
    <PageLoading
      shape="cards"
      headFields={["w-44"]}
      grid="gap-6 lg:grid-cols-[19rem_1fr]"
      items={["plain", "list"]}
    />
  );
}
