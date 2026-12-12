import CheckIcon from "lucide-react/dist/esm/icons/check";
import {
  type ComponentProps,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Button } from "./button";

const COPIED_LABEL_MS = 2000;

export type CopyResult = "copied" | "failed";

interface CopyButtonProps {
  /** Accessible name while idle, when the visible "Copiar" is not enough (it says what is copied). */
  name?: string;
  /**
   * Called when the "Copiado" label times out back to "Copiar", `COPIED_LABEL_MS` after the last success; not called when
   * a refusal resets the label early.
   */
  onRest?: () => void;
  /** Where the screen writes its own sentence ("Endereço copiado.", the refusal); the button only changes its label. */
  onResult: (result: CopyResult) => void;
  size?: ComponentProps<typeof Button>["size"];
  text: string;
}

/**
 * "Copiar" that becomes "Copiado" with a check for `COPIED_LABEL_MS` and goes back. Without the clipboard (an http page,
 * an old browser) or if it refuses, the label is "Copiar" at once (a refusal right after a success cancels the pending
 * "Copiado" timer, so `onRest` does not fire) and the screen tells the person to select the text.
 */
export function CopyButton({
  name,
  onRest,
  onResult,
  size = "sm",
  text,
}: CopyButtonProps) {
  const [copied, setCopied] = useState(false);
  const [copies, setCopies] = useState(0);
  const onRestRef = useRef(onRest);
  useEffect(() => {
    onRestRef.current = onRest;
  });
  useEffect(() => {
    if (copies === 0) {
      return;
    }
    const timer = setTimeout(() => {
      setCopied(false);
      onRestRef.current?.();
    }, COPIED_LABEL_MS);
    return () => clearTimeout(timer);
  }, [copies]);
  const fail = useCallback(() => {
    setCopied(false);
    setCopies(0);
    onResult("failed");
  }, [onResult]);
  const copy = useCallback(() => {
    if (navigator.clipboard === undefined) {
      fail();
      return;
    }
    navigator.clipboard
      .writeText(text)
      .then(() => {
        onResult("copied");
        setCopied(true);
        setCopies((count) => count + 1);
      })
      .catch(fail);
  }, [fail, onResult, text]);
  return (
    <Button
      aria-label={copied ? "Copiado" : name}
      onClick={copy}
      size={size}
      type="button"
      variant="outline"
    >
      {copied ? (
        <>
          <CheckIcon aria-hidden="true" data-icon="inline-start" />
          Copiado
        </>
      ) : (
        "Copiar"
      )}
    </Button>
  );
}
