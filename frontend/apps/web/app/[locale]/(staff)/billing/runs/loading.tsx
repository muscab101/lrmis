import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the two buttons, three numbers, the place filter, then the runs table. */
export default function Loading() {
  return (
    <PageLoading
      headButtons={2}
      chips={3}
      filters={["h-[58px] w-40", "h-[58px] w-40", "h-[58px] w-40", "h-[58px] w-40"]}
      cols="- - - - - - - -"
    />
  );
}
