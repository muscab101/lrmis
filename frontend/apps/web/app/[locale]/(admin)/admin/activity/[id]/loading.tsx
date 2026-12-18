import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the day picker, the day summary, then the pages opened. */
export default function Loading() {
  return (
    <PageLoading
      shape="cards"
      headFields={["w-44"]}
      grid="gap-6"
      items={["facts", "table:1:- - -"]}
    />
  );
}
