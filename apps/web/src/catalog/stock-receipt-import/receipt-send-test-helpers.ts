import type { ReceiptReadyRow } from "./receipt-rows";

export function ready(
  index: number,
  quantity = 3,
  unitCost = "10.00"
): ReceiptReadyRow {
  const id = String(index).padStart(12, "0");
  return {
    balanceAfter: 5 + quantity,
    balanceBefore: 5,
    productId: `0199c2d0-0000-7000-8000-${id}`,
    productName: `Produto ${index}`,
    quantity,
    rowNumber: index + 1,
    source: {
      name: `Produto ${index}`,
      quantity: String(quantity),
      unitCost: unitCost.replace(".", ","),
    },
    unitCost,
    variantId: `0199c2d0-0000-7000-9000-${id}`,
  };
}

export const rpcError = (
  code: string,
  data?: { reason: string }
): Error & { code: string } =>
  Object.assign(new Error(code), {
    code,
    defined: false,
    ...(data ? { data } : {}),
  });
