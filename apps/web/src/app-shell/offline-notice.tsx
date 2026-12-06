import CloudOffIcon from "lucide-react/dist/esm/icons/cloud-off";
import { type ReactNode, useCallback, useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/ui/alert";
import { Button } from "@/ui/button";
import { tryConnectionNow } from "../lib/browser-connection";

/**
 * The one "Sem conexão." notice of a screen or a dialog step: the title, the tone and the icon are fixed here,
 * so no screen words them its own way; the screen says only what still works and what waits for the connection.
 * It serves the screens that keep working from the device (Clientes, Estoque, Histórico, Produtos, Nova venda)
 * and the steps that need the connection for one action, such as the product import. It sits at the top, in the
 * flow, with no close: it goes away when the connection returns. It has no button either, except with `tryNow`,
 * for a dialog that covers the strip of the shell: the piece then draws "Tentar agora" itself and stacks the
 * description. A whole screen that reads and writes only on the server, with the "Tentar agora" button, has
 * `ConnectionRequiredSlot` instead.
 */
export function OfflineNotice({
  children,
  id,
  tryNow = false,
}: {
  children: ReactNode;
  id?: string | undefined;
  tryNow?: boolean | undefined;
}) {
  const [trying, setTrying] = useState(false);
  const handleTry = useCallback(() => {
    if (trying) {
      return;
    }
    setTrying(true);
    tryConnectionNow().finally(() => setTrying(false));
  }, [trying]);
  return (
    <Alert id={id} variant="warning">
      <CloudOffIcon aria-hidden="true" />
      <AlertTitle>Sem conexão.</AlertTitle>
      {tryNow ? (
        <AlertDescription stacked>
          {children}
          <Button
            aria-busy={trying}
            onClick={handleTry}
            size="sm"
            type="button"
            variant="outline"
          >
            {trying ? "Tentando…" : "Tentar agora"}
          </Button>
        </AlertDescription>
      ) : (
        <AlertDescription>{children}</AlertDescription>
      )}
    </Alert>
  );
}
