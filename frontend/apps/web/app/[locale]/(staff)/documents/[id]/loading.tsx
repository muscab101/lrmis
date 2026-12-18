import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the certificate, then its details. */
export default function Loading() {
  return <PageLoading shape="cards" width="mx-auto max-w-4xl" items={["map", "facts"]} />;
}
