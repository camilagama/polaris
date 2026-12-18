import { Button } from "@/ui/button";
import {
  HIDE_PASSWORD,
  HIDE_PASSWORD_LABEL,
  SHOW_PASSWORD,
  SHOW_PASSWORD_LABEL,
} from "./password-texts";

export function PasswordRevealButton({
  controls,
  visible,
  onToggle,
}: {
  controls: string;
  visible: boolean;
  onToggle: () => void;
}) {
  return (
    <Button
      aria-controls={controls}
      aria-label={visible ? HIDE_PASSWORD_LABEL : SHOW_PASSWORD_LABEL}
      className="mr-1 text-muted-foreground hover:text-foreground"
      onClick={onToggle}
      size="xs"
      type="button"
      variant="ghost"
    >
      {visible ? HIDE_PASSWORD : SHOW_PASSWORD}
    </Button>
  );
}
