import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the owner facts beside their applications, then their houses. */
export default function Loading() {
  return (
    <PageLoading
      shape="cards"
      eyebrow
      actions={1}
      width="mx-auto max-w-5xl"
      grid="gap-6 lg:grid-cols-[1fr_1.2fr]"
      items={["facts", "table:1:- - -", "table:2:- - -"]}
    />
  );
}
