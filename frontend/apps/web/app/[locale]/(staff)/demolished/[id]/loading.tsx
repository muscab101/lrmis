import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the site map and facts, then the owners and bills. */
export default function Loading() {
  return (
    <PageLoading
      shape="cards"
      actions={2}
      grid="md:grid-cols-2"
      items={["map", "facts", "facts", "table:2"]}
    />
  );
}
