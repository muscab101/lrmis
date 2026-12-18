import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the signature and stamp boxes. */
export default function Loading() {
  return <PageLoading shape="cards" grid="gap-6 lg:grid-cols-2" items={["box", "box"]} />;
}
