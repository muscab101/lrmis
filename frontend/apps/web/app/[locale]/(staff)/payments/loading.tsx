import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the payment tabs, five numbers, then the search strip and the table. */
export default function Loading() {
  return (
    <PageLoading
      tabs={5}
      chips={5}
      chipGrid="sm:grid-cols-2 lg:grid-cols-5"
      strip={["w-full sm:w-80", "h-9 w-24"]}
      cols="- - - - - - - -"
    />
  );
}
