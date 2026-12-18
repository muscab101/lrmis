import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the certificate check result. */
export default function Loading() {
  return <PageLoading shape="cards" width="mx-auto max-w-2xl" items={["facts"]} />;
}
