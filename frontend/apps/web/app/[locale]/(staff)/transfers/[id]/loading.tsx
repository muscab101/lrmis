import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the buttons, then the transfer facts and the two sides. */
export default function Loading() {
  return (
    <PageLoading
      shape="cards"
      eyebrow
      desc={false}
      headButtons={2}
      width="mx-auto max-w-5xl"
      grid="md:grid-cols-2"
      items={["facts:2", "facts", "facts", "map", "list", "table:2"]}
    />
  );
}
