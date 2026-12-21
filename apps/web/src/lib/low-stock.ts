/** The limit of units from which a variant is Baixo, or null while the warning is off or not yet read on this device. */
export type LowStockThreshold = number | null;

/** Baixo is more than none and at most the limit; zero stays "Sem saldo" alone. */
export function isLowStock(
  quantity: number,
  lowStockThreshold: LowStockThreshold
): boolean {
  return (
    lowStockThreshold !== null && quantity > 0 && quantity <= lowStockThreshold
  );
}
