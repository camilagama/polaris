// @vitest-environment happy-dom
import type {
  ProductReadModel,
  PublicCatalogProfileReadModel,
} from "@polaris/contracts";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { useCallback, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { connectionControlProps } from "../app-shell/connection-required-notice";
import type { PublicProfileDraft } from "./public-catalog-model";
import { ProductsCard, ProfileForm, SwitchCard } from "./public-catalog-panels";

afterEach(cleanup);

const noop = () => undefined;
const NO_RESULT = /Nenhum produto com/;
const NO_FEEDBACK = { error: null, notice: null };

const product = (n: number) =>
  ({ id: `p${n}`, name: `Item ${n}` }) as ProductReadModel;

const products = (count: number) =>
  Array.from({ length: count }, (_, index) => product(index + 1));

function profileWith(published: boolean) {
  return {
    description: null,
    instagram: null,
    publicName: "Loja",
    published,
    slug: "loja",
    version: 2,
    whatsapp: null,
  } as PublicCatalogProfileReadModel;
}

function switchCard(props: Partial<ComponentProps<typeof SwitchCard>>) {
  return (
    <SwitchCard
      canOpenSubscription
      changed={false}
      feedback={NO_FEEDBACK}
      online
      onToggle={noop}
      pending={false}
      planBlocks={false}
      profile={profileWith(false)}
      publicOrigin="https://catalogo.example"
      visibility="off"
      {...props}
    />
  );
}

function productsCard(props: Partial<ComponentProps<typeof ProductsCard>>) {
  return (
    <ProductsCard
      feedback={NO_FEEDBACK}
      onChange={noop}
      online
      pending={false}
      planBlocks={false}
      products={products(2)}
      shown={new Set(["p1"])}
      {...props}
    />
  );
}

const button = (name: string) =>
  screen.getByRole<HTMLButtonElement>("button", { name });

/** The form over a draft of its own, as the page holds it. */
function NewProfile() {
  const [draft, setDraft] = useState<PublicProfileDraft>({
    description: "",
    instagram: "",
    publicName: "",
    slug: "",
    whatsapp: "",
  });
  const [slugEdited, setSlugEdited] = useState(false);
  const handleSlugEdited = useCallback(() => setSlugEdited(true), []);
  return (
    <ProfileForm
      changed
      disabled={false}
      draft={draft}
      feedback={NO_FEEDBACK}
      hasProfile={false}
      onChange={setDraft}
      online
      onSlugEdited={handleSlugEdited}
      onSubmit={noop}
      pending={false}
      problem={null}
      slugEdited={slugEdited}
    />
  );
}

describe("o endereço do catálogo", () => {
  it("digitado à mão, fica quando o nome muda", () => {
    render(<NewProfile />);
    const address = screen.getByLabelText<HTMLInputElement>("Endereço");

    fireEvent.change(address, { target: { value: "ana-importados" } });
    fireEvent.change(screen.getByLabelText("Nome público"), {
      target: { value: "Loja da Ana" },
    });

    expect(address.value).toBe("ana-importados");
  });
});

describe("o interruptor do catálogo", () => {
  it("com o perfil não salvo, diz o motivo e não liga", () => {
    const onToggle = vi.fn();
    render(switchCard({ changed: true, onToggle }));

    const toggle = button("Ligar catálogo");
    fireEvent.click(toggle);

    expect(toggle.getAttribute("aria-disabled")).toBe("true");
    expect(
      document.getElementById(toggle.getAttribute("aria-describedby") ?? "")
        ?.textContent
    ).toBe("Salve o perfil antes de ligar ou desligar o catálogo.");
    expect(onToggle).not.toHaveBeenCalled();
  });

  it("sem o catálogo no plano, ainda dá para desligar o que está ligado", () => {
    const onToggle = vi.fn();
    render(
      switchCard({
        onToggle,
        planBlocks: true,
        profile: profileWith(true),
        visibility: "waiting-plan",
      })
    );

    fireEvent.click(button("Desligar catálogo"));

    expect(onToggle).toHaveBeenCalledTimes(1);
  });
});

describe("Mostrar todos e Tirar todos", () => {
  it("enquanto um comando está em andamento, ficam desligados", () => {
    render(productsCard({ pending: true }));

    expect(button("Mostrar todos").disabled).toBe(true);
    expect(button("Tirar todos").disabled).toBe(true);
  });

  it("sem o catálogo no plano e com todos já mostrados, Mostrar todos não tem o que fazer", () => {
    render(productsCard({ planBlocks: true, shown: new Set(["p1", "p2"]) }));

    expect(button("Mostrar todos").disabled).toBe(true);
    expect(button("Tirar todos").disabled).toBe(false);
  });

  it("sem conexão e sem o catálogo no plano, o motivo lido é o da conexão", () => {
    render(productsCard({ online: false, planBlocks: true }));

    expect(button("Mostrar todos").getAttribute("aria-describedby")).toBe(
      connectionControlProps(false)["aria-describedby"]
    );
  });
});

describe("a lista de produtos do catálogo", () => {
  it("sem produto ativo, não fala em busca sem resultado", () => {
    render(productsCard({ products: [], shown: new Set() }));

    expect(
      screen.getByText("Você ainda não tem produtos ativos.")
    ).toBeTruthy();
    expect(screen.queryByText(NO_RESULT)).toBeNull();
  });

  it("uma busca nova começa na primeira página", () => {
    render(productsCard({ products: products(60), shown: new Set() }));
    expect(screen.getAllByRole("listitem")).toHaveLength(50);
    fireEvent.click(button("Carregar mais"));
    expect(screen.getAllByRole("listitem")).toHaveLength(60);

    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "Item" },
    });

    expect(screen.getAllByRole("listitem")).toHaveLength(50);
  });
});
