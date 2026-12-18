import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the certificate, then its details. */
export default function Loading() {
  return (
    <PageLoading
      shape="cards"
      eyebrow
      actions={2}
      width="mx-auto max-w-4xl"
      grid="md:grid-cols-2"
      items={["sheet:2", "plain", "facts"]}
    />
  );
}
