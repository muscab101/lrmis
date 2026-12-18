import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the zone numbers card, then its houses. */
export default function Loading() {
  return (
    <PageLoading shape="cards" eyebrow actions={1} items={["progress", "rows:1:- - - - md"]} />
  );
}
