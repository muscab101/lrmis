import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the run facts and totals, then its batches. */
export default function Loading() {
  return (
    <PageLoading
      shape="cards"
      eyebrow
      actions={2}
      width="mx-auto max-w-5xl"
      grid="md:grid-cols-[1fr_1.2fr]"
      items={["plain", "facts", "table:2:- sm - - - -"]}
    />
  );
}
