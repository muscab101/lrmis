import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the batch numbers, then the bills table. */
export default function Loading() {
  return (
    <PageLoading eyebrow actions={1} headChips={3} width="mx-auto max-w-5xl" cols="- sm md - -" />
  );
}
