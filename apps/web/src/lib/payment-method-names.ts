import type { SalePaymentMethod } from "@polaris/domain/sales/sale-payment";

export const PAYMENT_METHOD_NAMES: ReadonlyArray<
  readonly [SalePaymentMethod, string]
> = [
  ["pix", "Pix"],
  ["cash", "Dinheiro"],
  ["credit_card", "Cartão de crédito"],
  ["debit_card", "Cartão de débito"],
  ["bank_transfer", "Transferência bancária"],
  ["other", "Outro"],
];
