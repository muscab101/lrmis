import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the message numbers, the recipients beside the message. */
export default function Loading() {
  return (
    <PageLoading
      shape="cards"
      eyebrow
      desc={false}
      headChips={5}
      grid="gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]"
      items={["rows:1:- - - -", "facts"]}
    />
  );
}
