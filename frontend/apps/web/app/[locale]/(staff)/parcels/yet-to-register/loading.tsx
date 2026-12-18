import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the assign-zones card, then the table. */
export default function Loading() {
  return (
    <PageLoading
      tabs={3}
      topCard={["w-full sm:w-52", "w-full sm:w-52", "w-full sm:w-32", "h-9 w-28"]}
      strip={["w-44"]}
      cols="- - - - - md -"
    />
  );
}
