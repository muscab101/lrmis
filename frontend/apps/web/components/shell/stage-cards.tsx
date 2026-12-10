import type { LucideIcon } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { TabCount, tabClass } from "./tabs";

export interface StageCard {
  key: string;
  href: string;
  active: boolean;
  label: string;
  count: string;
  /** What the stage holds; shown when hovering the card. */
  line: string;
  icon?: LucideIcon;
  tone: "pending" | "approved" | "primary" | "muted";
}

const TONE: Record<StageCard["tone"], string> = {
  pending: "text-status-pending",
  approved: "text-status-approved",
  primary: "text-primary",
  muted: "text-muted-foreground",
};

/** Stages as plain links: name and count (and an icon, if given) on one line; the open one is underlined. */
export function StageCards({ cards, label }: { cards: StageCard[]; label: string }) {
  return (
    <nav className="mb-5 flex flex-wrap gap-5 border-b" aria-label={label}>
      {cards.map((c) => (
        <Link key={c.key} href={c.href} title={c.line} aria-current={c.active ? "page" : undefined} className={tabClass(c.active, "group")}>
          {c.icon && <c.icon className={`size-4 shrink-0 ${TONE[c.tone]}`} aria-hidden />}
          <span>{c.label}</span>
          <TabCount n={c.count} />
        </Link>
      ))}
    </nav>
  );
}
