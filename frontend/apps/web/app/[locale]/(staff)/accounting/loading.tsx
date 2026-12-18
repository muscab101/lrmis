import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the accounting tabs, the dates, number cards, the chart and cards. */
export default function Loading() {
  return <PageLoading shape="overview" tabs={12} />;
}
