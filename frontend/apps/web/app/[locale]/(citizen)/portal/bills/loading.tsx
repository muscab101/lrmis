import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the three totals, then a card for each bill. */
export default function Loading() {
  return <PageLoading headChips={3} rows="bills" />;
}
