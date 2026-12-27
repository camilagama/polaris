/**
 * The ways out of a list that the app takes with no load, from the list or from a dialog of it. The list says here how
 * to keep its choice (`list-return.ts`), and the way out calls it right before it goes: by then the entry a dialog has
 * on the phone left the history, and the current one is the list's. Apart from the hook so that whoever leaves does not
 * pull the connection.
 */
import { createContext, useContext } from "react";

const keepNothing = () => undefined;

const ListLeaveContext = createContext<() => void>(keepNothing);

export const ListLeaveScope = ListLeaveContext.Provider;

export const useListLeave = () => useContext(ListLeaveContext);
