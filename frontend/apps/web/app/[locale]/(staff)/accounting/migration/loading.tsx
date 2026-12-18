import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the upload card, then the table. */
export default function Loading() {
  return <PageLoading topCard strip={false} />;
}
