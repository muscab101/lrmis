import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the export buttons, three numbers, the tabs, then the table. */
export default function Loading() {
  return <PageLoading actions={2} chips={3} tabsBelow={3} />;
}
