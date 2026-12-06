import { describe, expect, it, vi } from "vitest";
import { ThumbnailCache, type ThumbnailDisk } from "./thumbnail-cache";
import { ThumbnailLoader } from "./thumbnail-queue";
import type { ThumbnailTransport } from "./thumbnail-transport";

/**
 * Who is on screen and who is listening, in the thumbnail queue: a capa shown by two rows stays shown until both
 * leave, a row that leaves twice counts once, nobody hears after `dispose`, and a capa whose lookup is running is
 * looked up once. The network is simulated; nothing here depends on the clock.
 */
const settle = async () => {
  for (let round = 0; round < 6; round += 1) {
    // biome-ignore lint/performance/noAwaitInLoops: each round lets the promises of the previous one run
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
};

const bytes = (id: string) => new Blob([`webp:${id}`], { type: "image/webp" });

const served: ThumbnailTransport = ({ ids }) =>
  Promise.resolve({
    items: new Map(ids.map((id) => [id, bytes(id)])),
    kind: "ok",
  });

/** A transport that answers every call only when the test lets it, so a batch stays in flight on purpose. */
function held() {
  const calls: string[][] = [];
  const waiting: (() => void)[] = [];
  const transport: ThumbnailTransport = ({ ids }) => {
    calls.push([...ids]);
    return new Promise((resolve) => {
      waiting.push(() =>
        resolve({
          items: new Map(ids.map((id) => [id, bytes(id)])),
          kind: "ok",
        })
      );
    });
  };
  return { calls, release: () => waiting.shift()?.(), transport };
}

function setup(transport: ThumbnailTransport, disk?: ThumbnailDisk) {
  let urls = 0;
  const cache = new ThumbnailCache({
    createUrl: () => {
      urls += 1;
      return `blob:thumb-${urls}`;
    },
    disk: disk ? Promise.resolve(disk) : null,
    now: () => 0,
    revokeUrl: () => undefined,
  });
  const loader = new ThumbnailLoader({
    cache,
    isOnline: () => true,
    organizationId: "org-1",
    random: () => 0.5,
    schedule: () => () => undefined,
    subscribeOnline: () => () => undefined,
    transport,
  });
  return { cache, loader };
}

describe("ThumbnailLoader: quem está na tela e quem ouve", () => {
  it("sair de uma de duas assinaturas da mesma capa mantém a outra avisada", async () => {
    const { loader } = setup(served);
    const first = vi.fn();
    const second = vi.fn();
    const stopFirst = loader.subscribe("a1", first);
    loader.subscribe("a1", second);
    stopFirst();
    loader.show("a1");
    await settle();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("uma capa em duas linhas continua na tela quando só uma delas sai", async () => {
    const { calls, release, transport } = held();
    const { loader } = setup(transport);
    loader.show("x1");
    await settle();
    const leaveFirst = loader.show("a1");
    loader.show("a1");
    await settle();
    leaveFirst();
    release();
    await settle();
    expect(calls).toEqual([["x1"], ["a1"]]);
  });

  it("quando as duas linhas da capa saem, ela deixa de ser pedida", async () => {
    const { calls, release, transport } = held();
    const { loader } = setup(transport);
    loader.show("x1");
    await settle();
    const leaveFirst = loader.show("a1");
    const leaveSecond = loader.show("a1");
    await settle();
    leaveFirst();
    leaveSecond();
    release();
    await settle();
    expect(calls).toEqual([["x1"]]);
  });

  it("uma linha que avisa a saída duas vezes só conta uma: a outra linha da capa segue na tela", async () => {
    const { calls, release, transport } = held();
    const { loader } = setup(transport);
    loader.show("x1");
    await settle();
    const leaveFirst = loader.show("a1");
    loader.show("a1");
    await settle();
    leaveFirst();
    leaveFirst();
    release();
    await settle();
    expect(calls).toEqual([["x1"], ["a1"]]);
  });

  it("depois de descartado, mostrar uma capa não consulta o cache nem pede nada", async () => {
    const { calls, transport } = held();
    const { cache, loader } = setup(transport);
    const lookup = vi.spyOn(cache, "lookup");
    loader.dispose();
    loader.show("a1");
    await settle();
    expect(lookup).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });

  it("depois de descartado, uma capa que o cache já tem não marca uso", async () => {
    const { transport } = held();
    const { cache, loader } = setup(transport);
    cache.store("a1", bytes("a1"));
    const used = vi.spyOn(cache, "used");
    loader.dispose();
    loader.show("a1");
    await settle();
    expect(used).not.toHaveBeenCalled();
  });

  it("uma consulta ao disco que termina depois do descarte não avisa quem ouvia a capa", async () => {
    const { transport } = held();
    let finish: () => void = () => undefined;
    const disk: ThumbnailDisk = {
      close: () => undefined,
      has: () => Promise.resolve(new Set<string>()),
      take: () =>
        new Promise((resolve) => {
          finish = () => resolve(new TextEncoder().encode("webp:a1").buffer);
        }),
      touch: () => Promise.resolve(),
      write: () => Promise.resolve(),
    };
    const { loader } = setup(transport, disk);
    const heard = vi.fn();
    loader.subscribe("a1", heard);
    loader.show("a1");
    await settle();
    loader.dispose();
    finish();
    await settle();
    expect(heard).not.toHaveBeenCalled();
  });

  it("a mesma capa mostrada de novo com a consulta ao cache ainda rodando não consulta duas vezes", () => {
    const { transport } = held();
    const { cache, loader } = setup(transport);
    const lookup = vi
      .spyOn(cache, "lookup")
      .mockImplementation(() => new Promise<string | null>(() => undefined));
    loader.show("a1");
    loader.show("a1");
    expect(lookup).toHaveBeenCalledTimes(1);
  });
});
