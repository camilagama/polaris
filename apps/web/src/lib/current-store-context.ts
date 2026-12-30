import { createContext } from "react";

export interface CurrentStore {
  billingSelfService: boolean;
  name: string;
  organizationId: string;
  role: string;
  timezone: string | null;
}

/**
 * The store on screen, for "Sair", which also stands where none is resolved: null there, instead of the error of
 * `useCurrentOrganization`.
 */
export const CurrentStoreContext = createContext<CurrentStore | null>(null);
