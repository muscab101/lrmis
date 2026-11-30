import { PageLoading } from "@/components/shell/page-loading";

/** Shown at once while a page (or the menus around it) is still coming, so a slow network never shows a blank screen. */
export default function Loading() {
  return <PageLoading fullScreen />;
}
