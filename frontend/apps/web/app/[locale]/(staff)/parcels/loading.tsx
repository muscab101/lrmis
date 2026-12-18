import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the export button, the plot tabs, then the search strip and the table. */
export default function Loading() {
  return (
    <PageLoading
      actions={1}
      tabs={3}
      strip={["w-full max-w-xs", "w-44", "ms-auto h-3 w-16"]}
      cols="md - md md lg - lg -"
    />
  );
}
