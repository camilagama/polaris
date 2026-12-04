import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";
import { cn } from "@/lib/utils";
import { SUPPORT_CLASS } from "./title-class";

/* Polaris v5.1: `warning` and `destructive` with a border and a background at 10%; the error in the light theme has
   a background at 6% and a title in medium weight, because on a whole screen the pink panel weighed more than the
   main action; `success` in the ink of the page, with its own border (the green stays for the exceptional). Only the
   error interrupts the screen reader (`role="alert"`); information, success and warning are a polite `status`. */
const alertVariants = cva(
  "group/alert relative grid w-full gap-0.5 rounded-lg border px-3 py-2.5 text-left text-sm has-[>svg]:grid-cols-[auto_1fr] has-[>svg]:gap-x-2 *:[svg:not([class*='size-'])]:size-4 *:[svg]:row-span-2 *:[svg]:translate-y-0.5 *:[svg]:text-current",
  {
    defaultVariants: {
      variant: "default",
    },
    variants: {
      variant: {
        default: "bg-card text-card-foreground",
        destructive:
          "border-destructive/30 bg-destructive/6 text-destructive *:data-[slot=alert-title]:font-medium *:data-[slot=alert-description]:text-destructive dark:bg-destructive/10",
        success:
          "border-foreground/15 bg-card text-foreground *:data-[slot=alert-description]:text-foreground",
        warning:
          "border-warning/30 bg-warning/10 text-warning *:data-[slot=alert-description]:text-warning",
      },
    },
  }
);

function Alert({
  announce = true,
  className,
  variant,
  ...props
}: React.ComponentProps<"div"> &
  VariantProps<typeof alertVariants> & {
    /** `false` drops the `role` when a region around the alert is already announced (`StatePanel role="alert"`). */
    announce?: boolean | undefined;
  }) {
  let role: "alert" | "status" | undefined;
  if (announce) {
    role = variant === "destructive" ? "alert" : "status";
  }
  return (
    <div
      className={cn(alertVariants({ variant }), className)}
      data-slot="alert"
      role={role}
      {...props}
    />
  );
}

function AlertTitle({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "font-semibold group-has-[>svg]/alert:col-start-2 [&_a]:underline [&_a]:underline-offset-3",
        className
      )}
      data-slot="alert-title"
      {...props}
    />
  );
}

const STACKED = "grid justify-items-start gap-2 [&_p:not(:last-child)]:mb-0";

function AlertDescription({
  className,
  stacked = false,
  ...props
}: React.ComponentProps<"div"> & { stacked?: boolean }) {
  return (
    <div
      className={cn(
        "text-pretty",
        SUPPORT_CLASS,
        "[&_a]:underline [&_a]:underline-offset-3 [&_p:not(:last-child)]:mb-4",
        stacked && STACKED,
        className
      )}
      data-slot="alert-description"
      {...props}
    />
  );
}

export { Alert, AlertDescription, AlertTitle };
