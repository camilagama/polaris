import type { VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";
import { buttonVariants } from "@/ui/button";
import { NewTabHint } from "@/ui/new-tab-hint";

type ButtonVariants = VariantProps<typeof buttonVariants>;

type LinkButtonProps = Omit<
  ComponentProps<"a">,
  "href" | "rel" | "target" | "children" | "style"
> &
  Pick<ButtonVariants, "size"> & {
    children?: React.ReactNode;
    /** Opens in another tab: the piece sets `target`, `rel` and the hint for the screen reader, so none of them is a prop. */
    external?: boolean;
    href: string;
    /** `link` is the text link (`TextLink`), not a button that navigates. */
    variant?: Exclude<NonNullable<ButtonVariants["variant"]>, "link">;
  };

/**
 * A link that looks like a `Button`: the action of a block that goes to another address. The one place where the
 * class of `buttonVariants` meets an `<a>` outside `ui/` (`scripts/ui-link-button-element-rules.test.ts`).
 * `className` is for layout only. The classes are merged with `cn`, as in `Button`: a class of the size or of the variant
 * that follows a class of the base wins over it (`outline` has `border-border` instead of `border-transparent`, and
 * `sm` and `xs` have `gap-1` instead of `gap-1.5`), so the link has what the button of that look has.
 */
export function LinkButton({
  children,
  className,
  external = false,
  size,
  variant,
  ...props
}: LinkButtonProps) {
  const classes = cn(buttonVariants({ size, variant }), className);
  if (external) {
    return (
      <a
        className={classes}
        data-slot="button"
        {...props}
        rel="noopener noreferrer"
        target="_blank"
      >
        {children}
        <NewTabHint />
      </a>
    );
  }
  return (
    <a className={classes} data-slot="button" {...props}>
      {children}
    </a>
  );
}
