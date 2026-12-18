import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the tabs, then the account card and form. */
export default function Loading() {
  return (
    <PageLoading shape="cards" width="mx-auto max-w-5xl" tabsBelow={4} items={["facts", "form"]} />
  );
}
