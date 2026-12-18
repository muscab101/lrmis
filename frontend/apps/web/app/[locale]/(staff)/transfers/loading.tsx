import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the transfer tabs, the find-a-plot card, then the list. */
export default function Loading() {
  return (
    <PageLoading
      tabs={2}
      topCard={["h-[60px] min-w-0 flex-1 basis-60", "h-9 w-20"]}
      topTitle={false}
      strip={["h-8 w-24", "h-8 w-24", "h-8 w-24", "h-8 w-24"]}
      cols="- - - - - - - -"
    />
  );
}
