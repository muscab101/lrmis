import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the zone numbers card, then its plots. */
export default function Loading() {
  return <PageLoading actions={2} topCard strip={false} />;
}
