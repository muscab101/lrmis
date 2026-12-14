"use client";

import { usePathname, useRouter } from "next/navigation";
import { useState, useTransition } from "react";

/**
 * A search or filter form (GET) that updates only the page's content, like a link in the app: the menu, header and
 * everything around stay, and the list changes when its new result is ready. A plain form would load the whole
 * website again. The address gets the same fields as before (the browser's Back still works).
 */
export function SearchForm({
  className,
  role,
  children,
  onChange,
}: {
  className?: string;
  role?: string;
  children: React.ReactNode;
  onChange?: React.FormEventHandler<HTMLFormElement>;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  // Which button sent the form (its name), so that button alone can show it is working.
  const [sentBy, setSentBy] = useState("");
  return (
    <form
      className={`${className ?? ""} transition-opacity data-[pending]:opacity-60`}
      role={role}
      aria-busy={pending || undefined}
      data-pending={pending || undefined}
      data-sent-by={pending && sentBy ? sentBy : undefined}
      onChange={onChange}
      onSubmit={(e) => {
        e.preventDefault();
        const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLElement | null;
        const data = new FormData(e.currentTarget, submitter);
        setSentBy(submitter?.getAttribute("name") ?? "");
        const query = new URLSearchParams();
        for (const [k, v] of data) if (typeof v === "string") query.append(k, v);
        // A Filter pop-up (a <details>) closes once its Apply button is pressed (or Enter in it), so the list shows.
        // Filters that apply on their own as a choice changes have no button and stay open while choosing.
        submitter?.closest("details")?.removeAttribute("open");
        startTransition(() => router.push(`${pathname}?${query}`, { scroll: false }));
      }}
    >
      {children}
    </form>
  );
}
