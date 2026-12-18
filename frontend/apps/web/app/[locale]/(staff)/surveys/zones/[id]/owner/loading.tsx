import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the new owner form. */
export default function Loading() {
  return <PageLoading shape="form" back width="mx-auto max-w-3xl" forms={[8]} />;
}
