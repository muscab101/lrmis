import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the transfer facts, the two sides, the map and documents. */
export default function Loading() {
  return (
    <PageLoading
      shape="cards"
      actions={2}
      grid="md:grid-cols-2"
      items={["facts:2", "facts", "facts", "map", "list", "table:2"]}
    />
  );
}
