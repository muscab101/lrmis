import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the check-a-certificate box. */
export default function Loading() {
  return <PageLoading shape="cards" width="mx-auto max-w-3xl" items={["check"]} />;
}
