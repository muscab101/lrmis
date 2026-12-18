import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the enter-totals card. */
export default function Loading() {
  return (
    <PageLoading
      shape="cards"
      eyebrow
      width="mx-auto max-w-5xl"
      items={["table:1:- - - - - - -"]}
    />
  );
}
