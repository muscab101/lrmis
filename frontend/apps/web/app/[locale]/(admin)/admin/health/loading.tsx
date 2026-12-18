import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the checks table beside the settings card. */
export default function Loading() {
  return (
    <PageLoading
      shape="cards"
      actions={1}
      grid="lg:grid-cols-[1fr_20rem]"
      items={["table", "list", "table:2"]}
    />
  );
}
