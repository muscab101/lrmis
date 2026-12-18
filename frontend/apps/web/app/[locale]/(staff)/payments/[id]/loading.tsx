import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the payment facts and its bills, then the evidence. */
export default function Loading() {
  return (
    <PageLoading
      shape="cards"
      eyebrow
      actions={1}
      width="mx-auto max-w-4xl"
      grid="md:grid-cols-2"
      items={["plain", "facts", "list:2"]}
    />
  );
}
