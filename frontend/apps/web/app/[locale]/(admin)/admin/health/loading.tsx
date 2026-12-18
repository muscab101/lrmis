import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the two tables beside the two cards. */
export default function Loading() {
  return (
    <PageLoading
      shape="cards"
      actions={1}
      grid="gap-6 lg:grid-cols-[1fr_20rem]"
      items={["rows:1:- - -+table:1:- - -", "facts+facts"]}
    />
  );
}
