import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the message form beside its preview. */
export default function Loading() {
  return (
    <PageLoading shape="cards" grid="lg:grid-cols-[minmax(0,1fr)_22rem]" items={["form", "list"]} />
  );
}
