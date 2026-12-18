import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the three boxes. */
export default function Loading() {
  return <PageLoading shape="card" fields={3} />;
}
