import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the steps, then the map beside the checks. */
export default function Loading() {
  return (
    <PageLoading
      shape="cards"
      eyebrow
      grid="lg:grid-cols-[1fr_22rem]"
      items={["plain:2", "editor", "facts"]}
    />
  );
}
