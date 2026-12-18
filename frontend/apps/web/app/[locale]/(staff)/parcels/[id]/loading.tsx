import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the plot facts beside its map, then its owners and bills. */
export default function Loading() {
  return (
    <PageLoading
      shape="cards"
      eyebrow
      actions={2}
      width="mx-auto max-w-5xl"
      grid="md:grid-cols-2"
      items={["plain", "map", "list:2", "facts", "facts"]}
    />
  );
}
