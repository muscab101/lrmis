import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the run facts and totals, then its batches. */
export default function Loading() {
  return (
    <PageLoading
      shape="cards"
      actions={2}
      grid="md:grid-cols-[1fr_1.2fr]"
      items={["facts", "facts", "table:2"]}
    />
  );
}
