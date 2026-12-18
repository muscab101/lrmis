import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the role cards. */
export default function Loading() {
  return <PageLoading shape="form" width="mx-auto max-w-6xl" forms={[3, 6, 6]} />;
}
