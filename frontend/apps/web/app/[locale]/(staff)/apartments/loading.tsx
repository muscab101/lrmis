import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the plot tabs, then the search strip and the table. */
export default function Loading() {
  return (
    <PageLoading
      tabs={3}
      strip={["w-full max-w-md", "w-40", "w-52", "ms-auto h-3 w-16"]}
      cols="- md - - - - lg -"
    />
  );
}
