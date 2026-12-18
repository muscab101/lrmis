import { PageLoading } from "@/components/shell/page-loading";

/** While this page is coming: the bills to pay and the pay form. */
export default function Loading() {
  return (
    <PageLoading shape="cards" eyebrow desc={false} width="mx-auto max-w-xl" items={["form"]} />
  );
}
