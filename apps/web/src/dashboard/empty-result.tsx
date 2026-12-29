import ChartColumnIcon from "lucide-react/dist/esm/icons/chart-column";
import ShoppingBagIcon from "lucide-react/dist/esm/icons/shopping-bag";
import WalletIcon from "lucide-react/dist/esm/icons/wallet";
import { LinkButton } from "@/ui/link-button";
import { EMPTY_TITLE_MAX, EmptyState } from "@/ui/empty-state";
import { NEW_EXPENSE_ADDRESS } from "../expenses/expense-month-link";

const RESULT_ICONS = [ShoppingBagIcon, WalletIcon, ChartColumnIcon];

interface EmptyResultProps {
  /** `expense:create`: the Despesas screen has this button only for who can use it, under the name of its own. */
  canCreateExpense: boolean;
  period: string;
}

/**
 * The sentence names the period; a period with two years ("30 de setembro de 2025 a 30 de setembro de 2026") does not
 * fit in `EMPTY_TITLE_MAX`, so there the period goes to the line of support and the sentence says "no período".
 */
function emptyResultText(period: string) {
  const named = `Sem vendas nem despesas em ${period}.`;
  return named.length <= EMPTY_TITLE_MAX
    ? {
        support: "Escolha outro período ou registre vendas e despesas.",
        title: named,
      }
    : {
        support: `${period}. Escolha outro ou registre vendas e despesas.`,
        title: "Sem vendas nem despesas no período.",
      };
}

/** A period with no sale and no expense: the sentence, and the two ways to give it something to show. */
export function EmptyResult({ canCreateExpense, period }: EmptyResultProps) {
  const { support, title } = emptyResultText(period);
  return (
    <EmptyState afterRead icon={RESULT_ICONS} support={support} title={title}>
      <LinkButton href="/sales">Nova venda</LinkButton>
      {canCreateExpense ? (
        <LinkButton href={NEW_EXPENSE_ADDRESS} variant="outline">
          Nova despesa
        </LinkButton>
      ) : null}
    </EmptyState>
  );
}
