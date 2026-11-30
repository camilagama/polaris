import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** The provisional mark (v5.1): an "i" whose dot is the brand red, one of the few uses of the color. */
function Logo({ className = "size-6" }: { className?: string }) {
  return (
    <svg aria-hidden="true" className={className} viewBox="0 0 24 24">
      <rect
        fill="currentColor"
        height="13"
        rx="1.2"
        width="2.4"
        x="10.8"
        y="9.2"
      />
      <circle cx="12" cy="4.4" fill="var(--mark)" r="2.7" />
    </svg>
  );
}

const VARIANT = {
  compact: {
    mark: "size-5",
    name: "text-sm font-semibold tracking-tight",
  },
  large: {
    mark: "size-6",
    name: "text-heading",
  },
} as const;

type BrandVariant = keyof typeof VARIANT;

/**
 * The mark beside the name, in two sizes: `compact` inside the shell (header and the "Mais" sheet, 20 px mark, 14 px
 * name) and `large` outside it (entry, acceptance, legal texts and the closed store, 24 px mark, `text-heading`).
 * With `href` the piece is the link to the start, with its own touch area and focus ring; without it, a paragraph.
 * `nameClassName` lets a place hide the word visually while the screen reader still reads it.
 */
export function Brand({
  className,
  href,
  nameClassName,
  variant,
}: {
  className?: string;
  href?: string | undefined;
  nameClassName?: string;
  variant: BrandVariant;
}): ReactNode {
  const { mark, name } = VARIANT[variant];
  const content = (
    <>
      <Logo className={mark} />
      <span className={nameClassName}>Polaris</span>
    </>
  );
  const own = cn("flex items-center gap-2", name);
  if (href === undefined) {
    return <p className={cn(own, "w-fit", className)}>{content}</p>;
  }
  return (
    <a
      className={cn(
        own,
        "touch-hit focus-ring relative w-fit rounded-sm",
        className
      )}
      href={href}
    >
      {content}
    </a>
  );
}
