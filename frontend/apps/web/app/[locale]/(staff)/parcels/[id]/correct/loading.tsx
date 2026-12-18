import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the map beside the new boundary. */
export default function Loading() {
  return (
    <PageLoading
      shape="cards"
      eyebrow
      desc={false}
      grid="lg:grid-cols-[1fr_22rem]"
      items={["editor", "facts"]}
    />
  );
}
