import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the steps and the two buttons. */
export default function Loading() {
  return <PageLoading shape="cards" items={["plain"]} />;
}
