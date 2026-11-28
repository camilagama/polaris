import type { Page } from "@playwright/test";

/** The ids of the commands waiting in every outbox database of the page, in the order they were kept. */
export async function outboxCommands(page: Page) {
  return await page.evaluate(async () => {
    const found: string[] = [];
    for (const { name } of await indexedDB.databases()) {
      if (!name) {
        continue;
      }
      // biome-ignore lint/performance/noAwaitInLoops: a handful of tiny databases
      const database = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(name);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => resolve(request.result);
      });
      if (database.objectStoreNames.contains("commands")) {
        const rows = await new Promise<{ commandId: string; seq: number }[]>(
          (resolve, reject) => {
            const request = database
              .transaction("commands", "readonly")
              .objectStore("commands")
              .getAll();
            request.onerror = () => reject(request.error);
            request.onsuccess = () => resolve(request.result);
          }
        );
        rows.sort((a, b) => a.seq - b.seq);
        found.push(...rows.map(({ commandId }) => commandId));
      }
      database.close();
    }
    return found;
  });
}

/**
 * Leaves pending commands of `user` for the store `organizationId` in the outbox database of this browser (the name
 * and schema the app derives: SHA-256 of the namespace, first 32 hex digits) and lists the namespace in
 * localStorage, replacing the list or, with `append`, adding to it.
 */
export async function seedOutbox(
  page: Page,
  seed: {
    append: boolean;
    at: string;
    commands: { payload: Record<string, unknown>; type: string }[];
    organizationId: string;
    user: string;
  }
) {
  return await page.evaluate(
    async ({ append, at, commands, organizationId, user }) => {
      const material = `polaris:v1:${user.length}:${user}:${organizationId}`;
      const digest = new Uint8Array(
        await crypto.subtle.digest(
          "SHA-256",
          new TextEncoder().encode(material)
        )
      );
      const key = [...digest]
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("")
        .slice(0, 32);
      const name = `polaris-outbox-${key}`;
      const database = await new Promise<IDBDatabase>((resolve, reject) => {
        const opening = indexedDB.open(name, 1);
        opening.onupgradeneeded = () => {
          const created = opening.result;
          created
            .createObjectStore("commands", { keyPath: "commandId" })
            .createIndex("seq", "seq", { unique: true });
          created.createObjectStore("meta");
        };
        opening.onsuccess = () => resolve(opening.result);
        opening.onerror = () => reject(opening.error);
      });
      const commandIds = commands.map(() => crypto.randomUUID());
      await new Promise<void>((resolve, reject) => {
        const tx = database.transaction(["commands", "meta"], "readwrite");
        for (const [index, { payload, type }] of commands.entries()) {
          tx.objectStore("commands").put({
            attempts: 0,
            baseVersion: null,
            commandId: commandIds[index],
            createdAt: at,
            deviceId: crypto.randomUUID(),
            lastAttemptAt: null,
            lease: "lease",
            organizationId,
            payload,
            rejection: null,
            seq: index + 1,
            status: "pending",
            type,
          });
        }
        tx.objectStore("meta").put(commands.length, "lastSeq");
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      database.close();
      const kept = append
        ? (JSON.parse(
            window.localStorage.getItem("polaris.offline.namespaces") ?? "[]"
          ) as { organizationId: string; userId: string }[])
        : [];
      kept.push({ organizationId, userId: user });
      window.localStorage.setItem(
        "polaris.offline.namespaces",
        JSON.stringify(kept)
      );
      return { commandIds, name };
    },
    seed
  );
}
