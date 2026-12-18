import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the payment facts, its checks and evidence. */
export default function Loading() {
  return (
    <PageLoading
      shape="cards"
      actions={1}
      grid="md:grid-cols-2"
      items={["facts", "facts", "list:2", "list:2"]}
    />
  );
}
