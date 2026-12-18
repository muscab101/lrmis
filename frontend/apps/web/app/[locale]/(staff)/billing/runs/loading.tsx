import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: three numbers, then the runs table. */
export default function Loading() {
  return <PageLoading chips={3} strip={false} />;
}
