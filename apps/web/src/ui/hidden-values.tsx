import EyeIcon from "lucide-react/dist/esm/icons/eye";
import EyeOffIcon from "lucide-react/dist/esm/icons/eye-off";
import { useCallback } from "react";
import { moneyParts, useHiddenValues } from "@/lib/hidden-values";
import { cn } from "@/lib/utils";
import { Button } from "./button";
import { Money } from "./money";

/**
 * "Esconder valores" (revisão de UI v7, § 6): the toggle (`aria-pressed`) and the text whose amounts it hides. The
 * name of the button stays "Esconder valores" in both states, as a toggle's name does, and the pressed state says
 * whether they are hidden; the eye changes with it. It is an icon button at every width (36 px with a 44 px touch
 * area), without a frame: the header, its one place, has no room for a label beside the sync chip, and a box
 * between the chip and the round account button would be a third shape in 150 px.
 */
export function HideValuesButton({ className }: { className?: string }) {
  const [hidden, setHidden] = useHiddenValues();
  const Icon = hidden ? EyeOffIcon : EyeIcon;
  const toggle = useCallback(() => setHidden(!hidden), [hidden, setHidden]);
  return (
    <Button
      aria-label="Esconder valores"
      aria-pressed={hidden}
      className={cn("aria-pressed:bg-accent", className)}
      onClick={toggle}
      size="icon-lg"
      type="button"
      variant="ghost"
    >
      <Icon aria-hidden="true" />
    </Button>
  );
}

/**
 * A text that may carry amounts ("Melhor dia: 18/10, R$ 1.840,00"): as it is while the values show, and with each
 * amount masked while they are hidden (the rest of the words, the percents and the counts stay).
 */
export function MoneyText({
  amountClassName,
  inline = false,
  text,
}: {
  /** The class of each amount: the weight of a value inside the sentence. */
  amountClassName?: string;
  /** The text is a sentence: its amounts take the face of the words (`Money inline`), not Geist Mono. */
  inline?: boolean;
  text: string;
}) {
  return (
    <>
      {moneyParts(text).map((part, index) =>
        part.money ? (
          <Money
            className={amountClassName}
            inline={inline}
            key={index}
            text={part.text}
          />
        ) : (
          part.text
        )
      )}
    </>
  );
}
