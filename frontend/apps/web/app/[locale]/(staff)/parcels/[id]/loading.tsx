import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the plot facts beside its map, then its owners and bills. */
export default function Loading() {
  return (
    <PageLoading
      shape="cards"
      actions={2}
      grid="md:grid-cols-2"
      items={["facts", "map", "table:2", "facts:2"]}
    />
  );
}
