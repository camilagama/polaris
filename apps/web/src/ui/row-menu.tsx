import MoreHorizontalIcon from "lucide-react/dist/esm/icons/ellipsis";
import type { ComponentProps, ReactNode } from "react";
import { Button } from "./button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "./dropdown-menu";

type RowMenuTriggerProps = Omit<
  ComponentProps<typeof Button>,
  "aria-label" | "children" | "className" | "disabled" | "size" | "variant"
>;

interface RowMenuProps {
  children: ReactNode;
  disabled?: boolean | undefined;
  /** "Mais ações para {nome}": the name of the row ends the label, so a screen reader tells the rows apart. */
  label: string;
  /** What the screen needs on the button: the `data-…` that finds it again to return the focus, or a `ref`. */
  triggerProps?: RowMenuTriggerProps & Record<`data-${string}`, string>;
}

/**
 * The "…" menu at the end of a list row: a ghost icon button with 32 px (44 px touch area) that opens the items to
 * the end of the row. The screen writes its own items as `children`; the trigger, the icon and the width of the menu
 * are the same in every list (`scripts/ui-source-rules.test.ts` rejects the label written by hand elsewhere).
 */
export function RowMenu({
  children,
  disabled,
  label,
  triggerProps,
}: RowMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            {...triggerProps}
            aria-label={label}
            disabled={disabled}
            size="icon"
            variant="ghost"
          />
        }
      >
        <MoreHorizontalIcon aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
