import { cva, type VariantProps } from "class-variance-authority";
import { CheckCircle2, CircleDashed, CircleDot, Clock, XCircle } from "lucide-react";
import * as React from "react";
import { cn } from "../lib/cn";

export const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap [&_svg]:size-3",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary-soft text-primary",
        outline: "text-foreground",
        accent: "border-transparent bg-accent-soft text-accent",
        muted: "border-transparent bg-muted text-muted-foreground",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

export function Badge({
  className,
  variant,
  ...props
}: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return <span data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...props} />;
}

/**
 * Status colours are identical across the product:
 * approved / registered / paid / active = green, rejected / overdue / not paid = red, pending = amber,
 * partial / invited = blue, draft = grey.
 * An icon and the coloured word, no box: the icon and word say the status, so colour is never the only signal.
 */
export type StatusTone = "draft" | "pending" | "approved" | "rejected" | "partial" | "paid";

const TONE_CLASSES: Record<StatusTone, string> = {
  draft: "text-status-draft",
  pending: "text-status-pending",
  approved: "text-status-approved",
  rejected: "text-status-rejected",
  partial: "text-status-partial",
  paid: "text-status-paid",
};

const TONE_ICON: Record<StatusTone, React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>> = {
  draft: CircleDashed,
  pending: Clock,
  approved: CheckCircle2,
  rejected: XCircle,
  partial: CircleDot,
  paid: CheckCircle2,
};

export function StatusBadge({
  tone,
  children,
  className,
}: {
  tone: StatusTone;
  children: React.ReactNode;
  className?: string;
}) {
  const Icon = TONE_ICON[tone];
  return (
    <span
      data-slot="status"
      className={cn("inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap", TONE_CLASSES[tone], className)}
    >
      <Icon className="size-3.5 shrink-0" aria-hidden />
      {children}
    </span>
  );
}
