import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the message numbers, the recipients beside the message. */
export default function Loading() {
  return (
    <PageLoading
      shape="cards"
      headChips={5}
      grid="lg:grid-cols-[minmax(0,1fr)_20rem]"
      items={["table", "facts"]}
    />
  );
}
