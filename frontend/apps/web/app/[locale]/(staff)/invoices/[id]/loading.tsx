import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the figures, then the bill details beside the payments. */
export default function Loading() {
  return (
    <PageLoading
      shape="cards"
      eyebrow
      actions={2}
      width="mx-auto max-w-5xl"
      grid="items-start md:grid-cols-[1.4fr_1fr]"
      items={["figures:2", "facts", "list"]}
    />
  );
}
