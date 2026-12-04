// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  dayOfYear,
  ENTRY_ART_DEADLINE_MS,
  ENTRY_ART_LIST_PATH,
  type EntryArtPicture,
  forgetEntryArtVisit,
  parseEntryArtList,
  pictureOfTheDay,
  pictureSources,
} from "./entry-art";
import { EntryScreen } from "./entry-ui";

/** The 11th of March 2027 at noon in São Paulo: day 69 of the year (from 0). */
const NOW = new Date("2027-03-11T15:00:00.000Z");
const ID_A = "0b3f7a52-6c1d-4e8a-9f20-1d2c3b4a5e6f";
const ID_B = "7d1e2f30-4a5b-4c6d-8e7f-90a1b2c3d4e5";
const PHRASE =
  "Vendas, estoque e resultado da sua loja, no celular e sem conexão.";

function picture(id: string, focus = "center"): EntryArtPicture {
  return {
    focus: focus as EntryArtPicture["focus"],
    id,
    large: { height: 2000, width: 1600 },
    small: { height: 1000, width: 800 },
  };
}

const listOf = (...pictures: EntryArtPicture[]) => ({
  images: pictures,
  version: 3,
});

interface Decode {
  reject: () => void;
  resolve: () => void;
}

const mounted: (() => void)[] = [];
let decodes: Decode[] = [];
let fetchMock: ReturnType<typeof vi.fn>;
let wide = true;

function answer(body: unknown, status = 200) {
  fetchMock.mockResolvedValue(
    new Response(JSON.stringify(body), {
      headers: { "content-type": "application/json" },
      status,
    })
  );
}

function mount(): HTMLElement {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => {
    root.render(
      <EntryScreen title="Entrar">
        <p>formulário</p>
      </EntryScreen>
    );
  });
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  const panel = host.querySelector<HTMLElement>("[data-entry-art]");
  if (!panel) {
    throw new Error("a metade direita não foi desenhada");
  }
  return panel;
}

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function settleDecode(index: number, ok: boolean) {
  await act(async () => {
    const decode = decodes[index];
    if (!decode) {
      throw new Error(`nenhum decode número ${index}`);
    }
    if (ok) {
      decode.resolve();
    } else {
      decode.reject();
    }
    await vi.advanceTimersByTimeAsync(0);
  });
}

const stateOf = (panel: HTMLElement) => panel.dataset.artState;
const hasReserve = (panel: HTMLElement) =>
  panel.querySelector("svg[data-skeleton-art]") !== null &&
  panel.textContent?.includes(PHRASE) === true;

beforeEach(() => {
  vi.useFakeTimers({
    now: NOW,
    toFake: ["Date", "setTimeout", "clearTimeout"],
  });
  forgetEntryArtVisit();
  wide = true;
  decodes = [];
  fetchMock = vi.fn(() => new Promise<Response>(() => undefined));
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("requestIdleCallback", undefined);
  vi.stubGlobal("matchMedia", (query: string) => ({
    addEventListener: () => undefined,
    matches: query === "(min-width: 1024px)" && wide,
    removeEventListener: () => undefined,
  }));
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  vi.spyOn(HTMLImageElement.prototype, "decode").mockImplementation(
    () =>
      new Promise<void>((resolve, reject) => {
        decodes.push({ reject: () => reject(new Error("decode")), resolve });
      })
  );
});

afterEach(() => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a metade direita da entrada", () => {
  it("abaixo de 1024 px fica no desenho e não pede nada, nem depois", async () => {
    wide = false;
    const panel = mount();
    expect(stateOf(panel)).toBe("reserve");
    expect(hasReserve(panel)).toBe(true);
    await advance(ENTRY_ART_DEADLINE_MS * 2);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(panel.querySelector("img")).toBeNull();
  });

  it("a partir de 1024 px abre vazio e só pede a lista depois do primeiro desenho, sem cookie", async () => {
    answer(listOf(picture(ID_A)));
    const panel = mount();
    expect(stateOf(panel)).toBe("waiting");
    expect(hasReserve(panel)).toBe(false);
    expect(panel.querySelector("img")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    await advance(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(ENTRY_ART_LIST_PATH);
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ credentials: "omit" });
  });

  it("mostra a imagem do dia só depois de decodificada, decorativa, com as duas larguras e o enquadre", async () => {
    answer(listOf(picture(ID_A), picture(ID_B, "top")));
    const panel = mount();
    await advance(1);
    const image = panel.querySelector("img");
    expect(stateOf(panel)).toBe("loading");
    expect(image?.parentElement?.className).toContain("opacity-0");
    // day 69 of 2027, two pictures: the second
    expect(image?.getAttribute("srcset")).toBe(
      `${ENTRY_ART_LIST_PATH}/${ID_B}/small 800w, ${ENTRY_ART_LIST_PATH}/${ID_B}/large 1600w`
    );
    expect(image?.getAttribute("sizes")).toBe("50vw");
    expect(image?.getAttribute("alt")).toBe("");
    expect(image?.getAttribute("fetchpriority")).toBe("low");
    expect(image?.getAttribute("decoding")).toBe("async");
    expect(image?.className).toContain("object-top");
    expect(image?.className).toContain("object-cover");
    await settleDecode(0, true);
    expect(stateOf(panel)).toBe("shown");
    expect(image?.parentElement?.className).toContain("opacity-100");
    expect(panel.getAttribute("aria-hidden")).toBe("true");
    expect(hasReserve(panel)).toBe(false);
    expect(panel.textContent).not.toContain(PHRASE);
    await advance(ENTRY_ART_DEADLINE_MS * 3);
    expect(stateOf(panel)).toBe("shown");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["a lista vazia", () => answer({ images: [], version: 0 })],
    [
      "a lista com um item inválido",
      () => answer(listOf({ ...picture(ID_A), id: "x" } as EntryArtPicture)),
    ],
    ["um 404", () => answer({ error: { code: "not_found" } }, 404)],
    [
      "a rede falhando",
      () => fetchMock.mockRejectedValue(new TypeError("Failed to fetch")),
    ],
    [
      "uma resposta que não é JSON",
      () => fetchMock.mockResolvedValue(new Response("<!doctype html>")),
    ],
  ])(
    "fica no desenho com %s, sem aviso nem erro no console",
    async (_name, arrange) => {
      const errors = vi.spyOn(console, "error");
      arrange();
      const panel = mount();
      await advance(1);
      expect(stateOf(panel)).toBe("reserve");
      expect(hasReserve(panel)).toBe(true);
      expect(panel.querySelector("img")).toBeNull();
      expect(errors).not.toHaveBeenCalled();
    }
  );

  it("fica no desenho quando a imagem falha ao decodificar", async () => {
    answer(listOf(picture(ID_A)));
    const panel = mount();
    await advance(1);
    await settleDecode(0, false);
    expect(stateOf(panel)).toBe("reserve");
    expect(panel.querySelector("img")).toBeNull();
    expect(hasReserve(panel)).toBe(true);
  });

  it("passados 3 s sem imagem decodificada entra o desenho, e a imagem que chega depois não troca nada", async () => {
    answer(listOf(picture(ID_A)));
    const panel = mount();
    await advance(1);
    expect(stateOf(panel)).toBe("loading");
    await advance(ENTRY_ART_DEADLINE_MS);
    expect(stateOf(panel)).toBe("reserve");
    await act(async () => {
      decodes[0]?.resolve();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(stateOf(panel)).toBe("reserve");
    expect(panel.querySelector("img")).toBeNull();
  });

  it("uma lista que nunca responde dá o desenho aos 3 s", async () => {
    const panel = mount();
    await advance(ENTRY_ART_DEADLINE_MS - 1);
    expect(stateOf(panel)).toBe("waiting");
    await advance(1);
    expect(stateOf(panel)).toBe("reserve");
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit | undefined;
    expect(init?.signal?.aborted).toBe(true);
  });

  it("sem conexão fica no desenho sem pedir nada", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const panel = mount();
    await advance(1);
    expect(stateOf(panel)).toBe("reserve");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("com economia de dados fica no desenho sem pedir nada", async () => {
    Object.defineProperty(navigator, "connection", {
      configurable: true,
      value: { saveData: true },
    });
    mounted.push(() => Reflect.deleteProperty(navigator, "connection"));
    const panel = mount();
    await advance(1);
    expect(stateOf(panel)).toBe("reserve");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("o que a visita decidiu vale para a próxima tela de entrada da mesma visita", async () => {
    answer({ images: [], version: 0 });
    mount();
    await advance(1);
    for (const unmount of mounted.splice(0)) {
      unmount();
    }
    answer(listOf(picture(ID_A)));
    const next = mount();
    expect(stateOf(next)).toBe("reserve");
    await advance(ENTRY_ART_DEADLINE_MS);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("as partes", () => {
  it("conta o dia do ano no aparelho, de 0", () => {
    expect(dayOfYear(new Date(2027, 0, 1, 0, 1))).toBe(0);
    expect(dayOfYear(new Date(2027, 0, 1, 23, 59))).toBe(0);
    expect(dayOfYear(new Date(2027, 11, 31, 12))).toBe(364);
    expect(dayOfYear(new Date(2028, 11, 31, 12))).toBe(365);
  });

  it("escolhe a imagem de índice dia mod N, na ordem do Admin", () => {
    const three = [picture(ID_A), picture(ID_B), picture(ID_A, "left")];
    expect(pictureOfTheDay(three, new Date(2027, 0, 1, 12))).toBe(three[0]);
    expect(pictureOfTheDay(three, new Date(2027, 0, 2, 12))).toBe(three[1]);
    expect(pictureOfTheDay(three, new Date(2027, 0, 4, 12))).toBe(three[0]);
    expect(pictureOfTheDay([], NOW)).toBeNull();
  });

  it("lê a lista inteira ou nada", () => {
    expect(parseEntryArtList(listOf(picture(ID_A)))).toEqual([picture(ID_A)]);
    expect(parseEntryArtList(null)).toEqual([]);
    expect(parseEntryArtList({ images: "x" })).toEqual([]);
    expect(
      parseEntryArtList(
        listOf(picture(ID_A), {
          ...picture(ID_B),
          focus: "middle",
        } as unknown as EntryArtPicture)
      )
    ).toEqual([]);
  });

  it("monta o srcset das duas larguras pela rota pública", () => {
    expect(pictureSources(picture(ID_A))).toEqual({
      sizes: "50vw",
      src: `${ENTRY_ART_LIST_PATH}/${ID_A}/large`,
      srcSet: `${ENTRY_ART_LIST_PATH}/${ID_A}/small 800w, ${ENTRY_ART_LIST_PATH}/${ID_A}/large 1600w`,
    });
  });
});
