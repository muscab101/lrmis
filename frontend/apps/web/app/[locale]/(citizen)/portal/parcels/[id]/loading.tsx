import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the plot facts and map, then its bills. */
export default function Loading() {
  return (
    <PageLoading
      shape="cards"
      grid="md:grid-cols-2"
      items={["facts", "map", "table:2", "list", "list"]}
    />
  );
}
