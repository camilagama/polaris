/**
 * For the ways out of a list that the app takes with no load: call right before going, once the entry a dialog has on
 * the phone left the history. Apart from the hook so that whoever leaves does not pull the connection.
 */
import { createContext, useContext } from "react";

const keepNothing = () => undefined;

const ListLeaveContext = createContext<() => void>(keepNothing);

export const ListLeaveScope = ListLeaveContext.Provider;

export const useListLeave = () => useContext(ListLeaveContext);
