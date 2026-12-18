import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the screens of the people working now. */
export default function Loading() {
  return <PageLoading shape="tiles" grid="md:grid-cols-2 xl:grid-cols-3" />;
}
