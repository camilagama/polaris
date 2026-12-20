import { implement } from "@orpc/server";
import { polarisContract } from "@polaris/contracts";
import {
  readStockSettings,
  saveStockSettings,
} from "@polaris/db/stock-settings-repository";
import type { WorkerBindings } from "../environment";
import type { withTenantRequestContext } from "../tenant-request-context";

interface StockSettingsRpcContext {
  bindings: WorkerBindings;
  request: Request;
  requestId: string;
}

const stockSettingsRepository = { readStockSettings, saveStockSettings };

/** The repository functions the handlers call; tests replace any of them. */
export type StockSettingsRepository = typeof stockSettingsRepository;

interface StockSettingsRpcDependencies {
  repository: Partial<StockSettingsRepository> | undefined;
  requestAuditId: (requestId: string) => string | null;
  toRpcError: (error: unknown) => never;
  withTenantRequestContext: typeof withTenantRequestContext;
}

/** Reading is for whoever sees the stock (the Stock and Home screens); changing the limit is a store setting. */
const READ_CAPABILITY = "inventory:read";
const SAVE_CAPABILITY = "organization:manage";

export function createStockSettingsRpcHandlers(
  dependencies: StockSettingsRpcDependencies
) {
  const implementContract =
    implement(polarisContract).$context<StockSettingsRpcContext>();
  const repository = { ...stockSettingsRepository, ...dependencies.repository };

  const get = implementContract.stockSettings.get.handler(
    ({ context, input }) =>
      dependencies
        .withTenantRequestContext({
          bindings: context.bindings,
          capability: READ_CAPABILITY,
          operation: (transaction, identity) =>
            repository.readStockSettings(transaction, identity),
          request: context.request,
          requestedOrganizationId: input.organizationId,
        })
        .catch(dependencies.toRpcError)
  );

  const save = implementContract.stockSettings.save.handler(
    ({ context, input }) =>
      dependencies
        .withTenantRequestContext({
          bindings: context.bindings,
          capability: SAVE_CAPABILITY,
          operation: (transaction, identity) =>
            repository.saveStockSettings(transaction, identity, {
              lowStockThreshold: input.lowStockThreshold,
              requestId: dependencies.requestAuditId(context.requestId),
            }),
          request: context.request,
          requestedOrganizationId: input.organizationId,
        })
        .catch(dependencies.toRpcError)
  );

  return { get, save };
}
