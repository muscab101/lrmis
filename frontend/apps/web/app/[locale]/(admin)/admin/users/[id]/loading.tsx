import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the account card, the tabs, then the form. */
export default function Loading() {
  return <PageLoading shape="cards" segs={4} items={["facts", "form"]} />;
}
