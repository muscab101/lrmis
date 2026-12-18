import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: who gets it and the message, beside its preview. */
export default function Loading() {
  return (
    <PageLoading
      shape="cards"
      eyebrow
      grid="gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]"
      items={["list+form", "facts"]}
    />
  );
}
