import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the collections tabs, three money cards and the lists. */
export default function Loading() {
  return <PageLoading shape="collections" tabs={7} />;
}
