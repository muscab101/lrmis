import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the place and its map, the facts and the owners, then the bills. */
export default function Loading() {
  return (
    <PageLoading
      shape="cards"
      eyebrow
      actions={2}
      width="mx-auto max-w-5xl"
      grid="md:grid-cols-2"
      items={["facts", "map", "facts", "facts", "table:2:- - - - - - - -"]}
    />
  );
}
