import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the add button, six numbers, then the tables. */
export default function Loading() {
  return <PageLoading actions={1} chips={6} strip={false} />;
}
