import { PageLoading } from "@/components/shell/page-loading";

/** Shown inside the menus at once while the page is still coming (a slow network or a slow page). */
export default function Loading() {
  return <PageLoading strip={["w-full max-w-xs", "w-44", "ms-auto h-3 w-16"]} />;
}
