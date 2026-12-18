import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the new-role button, then the roles table. */
export default function Loading() {
  return <PageLoading actions={1} cols="- lg - - - - -" />;
}
