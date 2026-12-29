import type { ListChoice, ListOpening } from "../lib/list-return-storage";

/**
 * How the Histórico was when a sale was opened from it: the filters and the scroll, kept in `sessionStorage` (the
 * detail is another page load, and the tab's own storage ends with it) and handed back when the person leaves
 * the detail by its "Voltar", and only for the sale it was opened from. That "Voltar" is a new step in the history, so a
 * snapshot nobody armed is not read: the browser's own "voltar" returns to the step that was left, and `lib/list-return.ts`
 * keeps the choice of that one. "Ver compras" of a customer leaves its filter in the same place,
 * already armed, so neither the name nor the ID is in the address. Both can be here, so `leave-browser.ts` clears it
 * with the session.
 */
export const HISTORY_RETURN_KEY = "polaris.sales.historyReturn";

type Store = Pick<Storage, "getItem" | "removeItem" | "setItem">;

/**
 * The filters as the Histórico keeps them, `status` still a string: this module is imported by the sign-out, which must
 * not pull the model of the list into every screen; the page reads the situation through `statusFromState`.
 */
interface StoredFilters {
  customer: string;
  customerId?: string | undefined;
  from: string;
  query: string;
  status: string;
  to: string;
}

export interface HistoryReturn {
  filters: StoredFilters;
  scrollY: number;
}

interface Stored extends HistoryReturn {
  armed: boolean;
  organizationId: string;
  saleId: string;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function parsedObject(raw: string): object | null {
  try {
    const value: unknown = JSON.parse(raw);
    return typeof value === "object" && value !== null ? value : null;
  } catch {
    // corrupted value
    return null;
  }
}

function storedFilters(filters: object): StoredFilters {
  return {
    customer: text(Reflect.get(filters, "customer")),
    customerId: text(Reflect.get(filters, "customerId")) || undefined,
    from: text(Reflect.get(filters, "from")),
    query: text(Reflect.get(filters, "query")),
    status: text(Reflect.get(filters, "status")),
    to: text(Reflect.get(filters, "to")),
  };
}

function parse(raw: string | null): Stored | null {
  const value = raw === null ? null : parsedObject(raw);
  if (value === null) {
    return null;
  }
  const organizationId: unknown = Reflect.get(value, "organizationId");
  const filters: unknown = Reflect.get(value, "filters");
  const scrollY: unknown = Reflect.get(value, "scrollY");
  if (
    typeof organizationId !== "string" ||
    typeof filters !== "object" ||
    filters === null
  ) {
    return null;
  }
  return {
    armed: Reflect.get(value, "armed") === true,
    filters: storedFilters(filters),
    organizationId,
    saleId: text(Reflect.get(value, "saleId")),
    scrollY:
      typeof scrollY === "number" && Number.isFinite(scrollY) && scrollY > 0
        ? Math.round(scrollY)
        : 0,
  };
}

function read(store: Store | null): Stored | null {
  try {
    return parse(store?.getItem(HISTORY_RETURN_KEY) ?? null);
  } catch {
    // storage blocked or full
    return null;
  }
}

function write(store: Store | null, stored: Stored): void {
  try {
    store?.setItem(HISTORY_RETURN_KEY, JSON.stringify(stored));
  } catch {
    // storage blocked or full
  }
}

/** The filters as `lib/list-return.ts` keeps them: the item search is its `query`, the others go in its `filter`. */
export function historyListChoice(filters: StoredFilters): ListChoice {
  const { query, ...others } = filters;
  return { filter: JSON.stringify(others), query };
}

export function historyFromListOpening(
  opening: ListOpening | null
): HistoryReturn | null {
  const others = opening === null ? null : parsedObject(opening.filter);
  return opening === null || others === null
    ? null
    : {
        filters: storedFilters({ ...others, query: opening.query }),
        scrollY: opening.scrollY,
      };
}

export function rememberHistoryReturn(
  store: Store | null,
  organizationId: string,
  saleId: string,
  state: HistoryReturn
): void {
  write(store, { ...state, armed: false, organizationId, saleId });
}

/** The next opening of the Histórico shows the sales of this customer, and no other filter. */
export function rememberCustomerPurchases(
  store: Store | null,
  organizationId: string,
  customer: { id: string; name: string }
): void {
  write(store, {
    armed: true,
    filters: {
      customer: customer.name,
      customerId: customer.id,
      from: "",
      query: "",
      status: "",
      to: "",
    },
    organizationId,
    saleId: "",
    scrollY: 0,
  });
}

export function armHistoryReturn(store: Store | null, saleId: string): void {
  const stored = read(store);
  if (stored === null || stored.saleId !== saleId) {
    return;
  }
  write(store, { ...stored, armed: true });
}

export function readHistoryReturn(
  store: Store | null,
  organizationId: string
): HistoryReturn | null {
  const stored = read(store);
  if (
    stored === null ||
    !stored.armed ||
    stored.organizationId !== organizationId
  ) {
    return null;
  }
  return { filters: stored.filters, scrollY: stored.scrollY };
}

export function clearHistoryReturn(store: Store | null): void {
  try {
    store?.removeItem(HISTORY_RETURN_KEY);
  } catch {
    // storage blocked or full
  }
}
