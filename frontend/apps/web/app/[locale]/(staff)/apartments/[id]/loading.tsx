import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the building numbers, then its flats or houses. */
export default function Loading() {
  return (
    <PageLoading eyebrow actions={1} headChips={4} width="mx-auto max-w-5xl" cols="- - - - - -" />
  );
}
