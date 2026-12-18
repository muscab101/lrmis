import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the valuation tabs, then the price check. */
export default function Loading() {
  return <PageLoading shape="cards" tabs={7} items={["price"]} />;
}
