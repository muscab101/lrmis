import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the owner facts beside their plots. */
export default function Loading() {
  return (
    <PageLoading
      shape="cards"
      actions={1}
      grid="lg:grid-cols-[1fr_1.2fr]"
      items={["facts", "table"]}
    />
  );
}
