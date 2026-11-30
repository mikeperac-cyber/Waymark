import { cn } from "@/lib/utils";

/** Shared small button style for the AI trigger and the table menu trigger. */
export const aiTriggerCls = cn(
  "inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
);
