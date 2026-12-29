import type { MouseEvent } from "react";
import { Button } from "@/ui/button";
import { ButtonGroup } from "@/ui/button-group";
import type { StockAction } from "./stock-command-model";
import { type StockRow, stockRowActions } from "./stock-list-model";
import { itemName } from "./stock-target";

/** Names the line, in the open panel, that says why the row buttons are off while a panel is open. */
export const PANEL_OPEN_REASON_ID = "stock-panel-open-reason";
export const PANEL_OPEN_REASON = "Feche o painel aberto para usar os botões.";

/** By the button's place in the row: "Informar custo" stands where "Contar" was and gives it back once the cost is known. */
export const triggerId = (variantId: string, action: StockAction) =>
  `stock-trigger-${variantId}-${action === "cost" ? "count" : action}`;

interface RowActionsProps {
  disabled: boolean;
  onOpen: (event: MouseEvent<HTMLButtonElement>) => void;
  row: StockRow;
}

/**
 * Narrower than the three buttons side by side (18.4 rem: "Dar entrada", "Informar custo" and "Baixar" in a row), the
 * row of the list (a container, `inventory-page.tsx`) stacks them, each as wide as the row and 44 px tall, apart from
 * each other, so none is pushed out of the card by the others. The width is in `rem`, so a bigger browser font
 * reaches it on a wider window.
 */
const STACKED_GROUP = "@max-[18.499rem]:flex-col @max-[18.499rem]:gap-2";
const STACKED_BUTTON =
  "@max-[18.499rem]:h-11 @max-[18.499rem]:w-full @max-[18.499rem]:flex-none @max-[18.499rem]:border-l! @max-[18.499rem]:rounded-md!";

/** The three commands of a variant, glued into one control: their touch areas are one piece. */
export function RowActions({ disabled, onOpen, row }: RowActionsProps) {
  return (
    <ButtonGroup
      aria-label={`Movimentos de ${itemName(row, ", ")}`}
      className={`w-full md:@3xl:w-fit md:@3xl:justify-self-end ${STACKED_GROUP}`}
    >
      {stockRowActions(row.target).map(({ action, label, name }) => (
        // aria-disabled, not disabled: the button stays reachable and reads why it is off (the line in the open panel)
        <Button
          aria-describedby={disabled ? PANEL_OPEN_REASON_ID : undefined}
          aria-disabled={disabled || undefined}
          aria-label={name}
          className={`h-ctl-sm flex-1 md:@3xl:h-ctl-md md:@3xl:flex-none ${STACKED_BUTTON}`}
          data-stock-action={action}
          data-variant-id={row.id}
          id={triggerId(row.id, action)}
          key={action}
          onClick={disabled ? undefined : onOpen}
          type="button"
          variant="outline"
        >
          {label}
        </Button>
      ))}
    </ButtonGroup>
  );
}
