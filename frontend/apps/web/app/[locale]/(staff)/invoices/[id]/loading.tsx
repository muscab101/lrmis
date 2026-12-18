import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the bill lines beside the bill facts and payments. */
export default function Loading() {
  return (
    <PageLoading
      shape="cards"
      actions={2}
      grid="md:grid-cols-[1.4fr_1fr]"
      items={["table", "facts", "list"]}
    />
  );
}
