import type { Api, Problem } from "./api";
import type { OrganizationPage } from "./types";

export type StoreById =
  | { kind: "found"; name: string }
  | { kind: "missing" }
  | { kind: "failed"; problem: Problem };

/** A store's name by its exact ID, through the store search (not audited). */
export async function readStoreById(api: Api, id: string): Promise<StoreById> {
  const parameters = new URLSearchParams({ limit: "1", query: id });
  const answer = await api.get<OrganizationPage>(
    `/api/organizations?${parameters.toString()}`
  );
  if (!answer.ok) {
    return { kind: "failed", problem: answer.problem };
  }
  const found = Array.isArray(answer.data?.organizations)
    ? answer.data.organizations.find((item) => item.id === id)
    : undefined;
  return found === undefined
    ? { kind: "missing" }
    : { kind: "found", name: found.name };
}
