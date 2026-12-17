// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/ui/dialog";
import { planRead } from "../lib/plan-read";
import { NearLimitNotice, useNearLimitRead } from "./limit-help";
import type { NearLimitView } from "./limit-help-model";

const connection = { online: true };
const readPlan = vi.fn();
const navigate = vi.fn();

vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    billingSelfService: true,
    organization: { role: "owner" },
    organizationId: "org-a",
  }),
}));
vi.mock("../lib/browser-connection", () => ({
  useConnectionOnline: () => connection.online,
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: (input: unknown) => readPlan(input) },
  },
}));
vi.mock("../app-shell/address", () => ({
  navigateInApp: (href: string) => navigate(href),
}));

const near: NearLimitView = {
  freeableProducts: 2,
  kind: "near",
  proMax: null,
  usage: { max: 50, subject: "variants", used: 47 },
};

const PRO = "Conhecer o Pro";
const ARCHIVED = "Ver arquivados";

function Page({ children }: { children: React.ReactNode }) {
  return (
    <>
      <button id="outro" type="button">
        Outro
      </button>
      <main id="conteudo" tabIndex={-1}>
        {children}
      </main>
    </>
  );
}

function Screen({
  freeable = "link",
  holdSpace = false,
}: {
  freeable?: "hidden" | "link" | "plain";
  holdSpace?: boolean;
}) {
  const read = useNearLimitRead("variants");
  return (
    <NearLimitNotice
      freeable={freeable}
      holdSpace={holdSpace}
      view={read.view}
    />
  );
}

const flush = () =>
  act(async () => {
    for (let tick = 0; tick < 6; tick += 1) {
      // biome-ignore lint/performance/noAwaitInLoops: each microtask turn must finish before the next
      await Promise.resolve();
    }
  });

const planOf = (variants: number) => ({
  limits: { goals: 1, images: 50, variants: 50 },
  state: "free",
  usage: { freeable: { products: 2 }, goals: 0, images: 0, variants },
});

const linkNamed = (name: string) =>
  [...document.querySelectorAll("a")].find((a) => a.textContent === name) as
    | HTMLAnchorElement
    | undefined;
const main = () => document.getElementById("conteudo");

beforeEach(() => {
  connection.online = true;
  readPlan.mockReset();
  navigate.mockReset();
  planRead.clear();
});

afterEach(cleanup);

describe("o aviso do limite perto some com o foco num link dele", () => {
  const mountNotice = (
    props: { freeable?: "link"; holdSpace?: boolean } = {}
  ) => {
    const view = render(
      <Page>
        <NearLimitNotice freeable="link" view={near} {...props} />
      </Page>
    );
    const without = (next: NearLimitView | null = null) =>
      view.rerender(
        <Page>
          <NearLimitNotice freeable="link" view={next} {...props} />
        </Page>
      );
    return { view, without };
  };

  it("foco em Conhecer o Pro e o aviso some: o foco está em #conteudo", () => {
    const { without } = mountNotice();
    act(() => linkNamed(PRO)?.focus());
    expect(document.activeElement).toBe(linkNamed(PRO));

    without();

    expect(linkNamed(PRO)).toBeUndefined();
    expect(document.activeElement).toBe(main());
  });

  it("foco em Ver arquivados e o aviso some: o foco está em #conteudo", () => {
    const { without } = mountNotice();
    act(() => linkNamed(ARCHIVED)?.focus());
    expect(document.activeElement).toBe(linkNamed(ARCHIVED));

    without();

    expect(linkNamed(ARCHIVED)).toBeUndefined();
    expect(document.activeElement).toBe(main());
  });

  it("a conexão que cai tira o aviso de Produtos e o foco vai a #conteudo", async () => {
    readPlan.mockResolvedValue(planOf(47));
    const view = render(
      <Page>
        <Screen />
      </Page>
    );
    await flush();
    act(() => linkNamed(PRO)?.focus());
    expect(document.activeElement).toBe(linkNamed(PRO));

    connection.online = false;
    view.rerender(
      <Page>
        <Screen />
      </Page>
    );
    await flush();

    expect(linkNamed(PRO)).toBeUndefined();
    expect(document.activeElement).toBe(main());
  });

  it("com o vão guardado o link fica na página, invisível: o foco sai dele e vai a #conteudo", () => {
    const { without } = mountNotice({ holdSpace: true });
    act(() => linkNamed(PRO)?.focus());
    expect(document.activeElement).toBe(linkNamed(PRO));

    without();

    const held = linkNamed(PRO);
    expect(held?.closest("p")?.className).toContain("invisible");
    expect(document.activeElement).not.toBe(held);
    expect(document.activeElement).toBe(main());
  });

  it("sem a segunda linha, o link invisível do vão guardado é o mesmo da página e perde o foco para #conteudo", () => {
    const view = render(
      <Page>
        <NearLimitNotice holdSpace view={near} />
      </Page>
    );
    const pro = linkNamed(PRO);
    act(() => pro?.focus());
    expect(document.activeElement).toBe(pro);

    view.rerender(
      <Page>
        <NearLimitNotice holdSpace view={null} />
      </Page>
    );

    expect(linkNamed(PRO)).toBe(pro);
    expect(pro?.closest("p")?.className).toContain("invisible");
    expect(document.activeElement).toBe(main());
  });

  it("com o vão guardado e o foco em Ver arquivados (que sai da página), o foco vai a #conteudo", () => {
    const { without } = mountNotice({ holdSpace: true });
    act(() => linkNamed(ARCHIVED)?.focus());

    without();

    expect(linkNamed(ARCHIVED)).toBeUndefined();
    expect(document.activeElement).toBe(main());
  });

  it("a recusa do limite que toma a linha (hidden) também leva o foco a #conteudo", () => {
    const { view } = mountNotice();
    act(() => linkNamed(PRO)?.focus());

    view.rerender(
      <Page>
        <NearLimitNotice freeable="link" hidden view={near} />
      </Page>
    );

    expect(document.activeElement).toBe(main());
  });

  it("dentro de um diálogo o foco vai ao diálogo, e não atrás dele", () => {
    const tree = (shown: NearLimitView | null) => (
      <Page>
        <Dialog modal={false} open>
          <DialogContent>
            <DialogTitle>Produto</DialogTitle>
            <DialogDescription>Dados do produto</DialogDescription>
            <NearLimitNotice freeable="link" view={shown} />
          </DialogContent>
        </Dialog>
      </Page>
    );
    const view = render(tree(near));
    act(() => linkNamed(PRO)?.focus());
    expect(document.activeElement).toBe(linkNamed(PRO));
    const dialog = document.querySelector('[data-slot="dialog-content"]');
    expect(dialog).not.toBeNull();

    view.rerender(tree(null));

    expect(linkNamed(PRO)).toBeUndefined();
    expect(document.activeElement).toBe(dialog);
    expect(document.activeElement).not.toBe(main());
  });

  it("quem está em outro controle fica onde está", () => {
    const { without } = mountNotice();
    act(() => linkNamed(PRO)?.focus());
    const outro = document.getElementById("outro");
    act(() => outro?.focus());

    without();

    expect(document.activeElement).toBe(outro);
  });

  it("quem está em outro controle fica onde está também com o vão guardado", () => {
    const { without } = mountNotice({ holdSpace: true });
    act(() => linkNamed(PRO)?.focus());
    const outro = document.getElementById("outro");
    act(() => outro?.focus());

    without();

    expect(document.activeElement).toBe(outro);
  });

  it("sem foco em nada, o aviso some e nada ganha o foco", () => {
    const { without } = mountNotice();
    expect(document.activeElement).toBe(document.body);

    without();

    expect(document.activeElement).toBe(document.body);
  });

  it("um aviso que muda de número sem sair não move o foco", () => {
    const { without } = mountNotice();
    act(() => linkNamed(PRO)?.focus());

    without({ ...near, usage: { max: 50, subject: "variants", used: 48 } });

    expect(document.activeElement).toBe(linkNamed(PRO));
  });

  it("só a segunda linha some (nada mais a liberar) com o foco em Ver arquivados: o foco vai a #conteudo", () => {
    const { without } = mountNotice();
    act(() => linkNamed(ARCHIVED)?.focus());

    without({ ...near, freeableProducts: 0 });

    expect(linkNamed(ARCHIVED)).toBeUndefined();
    expect(linkNamed(PRO)).toBeDefined();
    expect(document.activeElement).toBe(main());
  });

  it("o clique com Ctrl abre outra aba e deixa o foco aqui: o aviso que some depois leva o foco a #conteudo", () => {
    const { without } = mountNotice();
    const pro = linkNamed(PRO);
    act(() => pro?.focus());

    fireEvent.click(pro as HTMLAnchorElement, { ctrlKey: true });
    expect(navigate).not.toHaveBeenCalled();
    without();

    expect(document.activeElement).toBe(main());
  });

  it("o foco que vai a outro controle e volta ao link ainda é seguido", () => {
    const { without } = mountNotice();
    act(() => linkNamed(PRO)?.focus());
    const outro = document.getElementById("outro");
    act(() => outro?.focus());
    act(() => linkNamed(PRO)?.focus());

    without();

    expect(document.activeElement).toBe(main());
  });

  it("tocar em Conhecer o Pro segue como hoje: vai à Assinatura e o aviso que sai depois não puxa o foco", () => {
    vi.useFakeTimers();
    try {
      const { without } = mountNotice();
      const pro = linkNamed(PRO);
      act(() => pro?.focus());

      fireEvent.click(pro as HTMLAnchorElement);
      act(() => {
        vi.advanceTimersByTime(10);
      });
      expect(navigate).toHaveBeenCalledWith("/configuracoes?aba=assinatura");

      without();

      expect(document.activeElement).not.toBe(main());
    } finally {
      vi.useRealTimers();
    }
  });

  it("tocar em Ver arquivados segue como hoje: vai a Produtos arquivados e o aviso que sai depois não puxa o foco", () => {
    vi.useFakeTimers();
    try {
      const { without } = mountNotice();
      const archived = linkNamed(ARCHIVED);
      act(() => archived?.focus());

      fireEvent.click(archived as HTMLAnchorElement);
      act(() => {
        vi.advanceTimersByTime(10);
      });
      expect(navigate).toHaveBeenCalledTimes(1);

      without();

      expect(document.activeElement).not.toBe(main());
    } finally {
      vi.useRealTimers();
    }
  });
});
