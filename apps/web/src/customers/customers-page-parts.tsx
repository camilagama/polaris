import PlusIcon from "lucide-react/dist/esm/icons/plus";
import type { MouseEvent, Ref } from "react";
import {
  ScreenTitle,
  TITLE_ACTION_CLASS,
  TitleLine,
} from "../app-shell/screen-title";
import { REGISTRY_LIST_WIDTH } from "../catalog/screen-parts";
import { Button } from "@/ui/button";
import { SearchField } from "@/ui/search-field";

/* The small parts of the customers screen: the title and the strip that says what still works without a connection. */

interface CustomersHeaderProps {
  /** The button that opens the form of a new customer; only on the list of the active ones. */
  newButton: {
    disabled: boolean;
    onClick: (event: MouseEvent<HTMLButtonElement>) => void;
    ref: Ref<HTMLButtonElement>;
  } | null;
  /** Gets the focus when "Tentar novamente" of the list removes the button that had it. */
  titleRef?: Ref<HTMLHeadingElement>;
}

export function CustomersHeader({ newButton, titleRef }: CustomersHeaderProps) {
  return (
    <TitleLine
      className={REGISTRY_LIST_WIDTH}
      action={
        newButton ? (
          <Button
            className={TITLE_ACTION_CLASS}
            disabled={newButton.disabled}
            onClick={newButton.onClick}
            ref={newButton.ref}
            type="button"
          >
            <PlusIcon aria-hidden="true" data-icon="inline-start" />
            Novo cliente
          </Button>
        ) : null
      }
    >
      <ScreenTitle ref={titleRef} tabIndex={-1}>
        Clientes
      </ScreenTitle>
    </TitleLine>
  );
}

interface CustomerSearchProps {
  onChange: (value: string) => void;
  value: string;
}

/** The search of the list, as in Produtos: by name, phone or e-mail, on the rows already read. */
export function CustomerSearch({ onChange, value }: CustomerSearchProps) {
  return (
    <SearchField
      className="md:max-w-sm"
      label="Buscar cliente"
      narrowBelowRem={15}
      onValueChange={onChange}
      placeholder="Nome, telefone ou e-mail"
      value={value}
    />
  );
}
