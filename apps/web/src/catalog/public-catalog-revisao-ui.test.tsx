// @vitest-environment happy-dom
import type {
  ProductReadModel,
  PublicCatalogProfileReadModel,
} from "@polaris/contracts";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  draftFromProfile,
  formatWhatsapp,
  hasProfileChanges,
} from "./public-catalog-model";
import { ProductsCard, ProfileForm, SwitchCard } from "./public-catalog-panels";
import { LoadMoreButton } from "./screen-parts";

const RE_CATALOGO = /catálogo$/;
const RE_ABRIR_O_CATALOGO = /Abrir o catálogo/;
const RE_WHATSAPP = /WhatsApp/;

const none = () => undefined;
const noFeedback = { error: null, notice: null };
const ADDRESS = "https://catalogo.example/loja-da-ana";

const profile: PublicCatalogProfileReadModel = {
  description: null,
  instagram: null,
  publicName: "Loja da Ana",
  published: true,
  slug: "loja-da-ana",
  version: 2,
  whatsapp: "11912345678",
};
const product = (id: string, name: string): ProductReadModel =>
  ({ id, name }) as ProductReadModel;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("o WhatsApp salvo aparece como o exemplo do campo (GES-52)", () => {
  it.each([
    ["11912345678", "(11) 91234-5678"],
    ["1112345678", "(11) 1234-5678"],
    ["5511912345678", "+55 (11) 91234-5678"],
    ["551112345678", "+55 (11) 1234-5678"],
    // an area code that starts like the country code is still an area code
    ["55912345678", "(55) 91234-5678"],
  ])("%s -> %s", (saved, shown) => {
    expect(formatWhatsapp(saved)).toBe(shown);
  });

  it("deixa como está o que não tem o formato de um número brasileiro", () => {
    for (const saved of ["", "123", "123456789", "12345678901234", "abc"]) {
      expect(formatWhatsapp(saved)).toBe(saved);
    }
  });

  it("não muda o que já está escrito com máscara", () => {
    expect(formatWhatsapp("(11) 91234-5678")).toBe("(11) 91234-5678");
  });

  it("o rascunho de um perfil salvo traz o número com máscara, e o campo o mostra", () => {
    const draft = draftFromProfile(profile);
    expect(draft.whatsapp).toBe("(11) 91234-5678");
    render(
      <ProfileForm
        changed={false}
        disabled={false}
        draft={draft}
        feedback={noFeedback}
        hasProfile
        onChange={none}
        online
        onSlugEdited={none}
        onSubmit={none}
        pending={false}
        problem={null}
        slugEdited
      />
    );
    const field = screen.getByLabelText(RE_WHATSAPP) as HTMLInputElement;
    expect(field.value).toBe("(11) 91234-5678");
    expect(field.placeholder).toBe("(11) 91234-5678");
  });

  it("o número com máscara não conta como alteração, e outro número conta", () => {
    const draft = draftFromProfile(profile);
    expect(hasProfileChanges(draft, profile)).toBe(false);
    // the same digits with other marks: the server drops them
    expect(
      hasProfileChanges({ ...draft, whatsapp: "11 91234 5678" }, profile)
    ).toBe(false);
    expect(
      hasProfileChanges({ ...draft, whatsapp: "11912345678" }, profile)
    ).toBe(false);
    expect(
      hasProfileChanges({ ...draft, whatsapp: "(11) 91234-5679" }, profile)
    ).toBe(true);
    // letters are not marks: the save goes and the server says so under the field
    expect(hasProfileChanges({ ...draft, whatsapp: "abc" }, profile)).toBe(
      true
    );
    expect(hasProfileChanges({ ...draft, whatsapp: "" }, profile)).toBe(true);
  });
});

describe("o endereço do catálogo no ar, escrito uma vez, com Copiar (GES-51)", () => {
  const renderSwitch = (visibility: "live" | "off" = "live") =>
    render(
      <SwitchCard
        canOpenSubscription
        changed={false}
        feedback={noFeedback}
        online
        onToggle={none}
        pending={false}
        planBlocks={false}
        profile={profile}
        publicOrigin="https://catalogo.example"
        visibility={visibility}
      />
    );

  it("mostra o endereço uma vez só, ao lado de Abrir o catálogo", () => {
    renderSwitch();
    expect(screen.getAllByText(ADDRESS)).toHaveLength(1);
    expect(
      screen
        .getByRole("link", { name: RE_ABRIR_O_CATALOGO })
        .getAttribute("href")
    ).toBe(ADDRESS);
    expect(screen.getByRole("button", { name: "Copiar" })).toBeTruthy();
  });

  it("não oferece Copiar com o catálogo fora do ar", () => {
    renderSwitch("off");
    expect(screen.queryByRole("button", { name: "Copiar" })).toBeNull();
    expect(screen.queryByText(ADDRESS)).toBeNull();
  });

  it("copia o endereço e diz que copiou, numa região viva", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    renderSwitch();
    fireEvent.click(screen.getByRole("button", { name: "Copiar" }));
    const status = await screen.findByText("Endereço copiado.");
    expect(writeText).toHaveBeenCalledWith(ADDRESS);
    expect(status.getAttribute("role")).toBe("status");
  });

  it("sem a área de transferência, ou se ela recusar, diz para selecionar e copiar", async () => {
    vi.stubGlobal("navigator", {});
    renderSwitch();
    fireEvent.click(screen.getByRole("button", { name: "Copiar" }));
    expect(
      screen.getByText("Não foi possível copiar. Selecione o endereço e copie.")
    ).toBeTruthy();
    cleanup();

    vi.stubGlobal("navigator", {
      clipboard: { writeText: vi.fn().mockRejectedValue(new Error("negado")) },
    });
    renderSwitch();
    fireEvent.click(screen.getByRole("button", { name: "Copiar" }));
    expect(
      await screen.findByText(
        "Não foi possível copiar. Selecione o endereço e copie."
      )
    ).toBeTruthy();
  });

  it("o campo Endereço fala só da regra, sem o endereço da loja", () => {
    render(
      <ProfileForm
        changed
        disabled={false}
        draft={{ ...draftFromProfile(profile), slug: "minha-loja" }}
        feedback={noFeedback}
        hasProfile
        onChange={none}
        online
        onSlugEdited={none}
        onSubmit={none}
        pending={false}
        problem={null}
        slugEdited
      />
    );
    const field = screen.getByLabelText("Endereço");
    const hint = document.getElementById(
      field.getAttribute("aria-describedby") ?? "sem-id"
    );
    expect(hint?.textContent).toBe(
      "3 a 40 letras minúsculas, números ou hífen."
    );
    expect(document.body.textContent).not.toContain("https://");
  });
});

describe("um interruptor por produto (GES-48, GES-49)", () => {
  const renderCard = (onChange = vi.fn(), shown: string[] = ["b"]) => {
    render(
      <ProductsCard
        feedback={noFeedback}
        onChange={onChange}
        online
        pending={false}
        planBlocks={false}
        products={[product("a", "Vestido"), product("b", "Blusa")]}
        shown={new Set(shown)}
      />
    );
    return onChange;
  };

  it("tem o nome 'Mostrar {nome} no catálogo' nos dois estados, e o estado em aria-checked", () => {
    renderCard();
    const dress = screen.getByRole("switch", {
      name: "Mostrar Vestido no catálogo",
    });
    const blouse = screen.getByRole("switch", {
      name: "Mostrar Blusa no catálogo",
    });
    expect(dress.getAttribute("aria-checked")).toBe("false");
    expect(blouse.getAttribute("aria-checked")).toBe("true");
    expect(screen.getAllByRole("switch")).toHaveLength(2);
  });

  it("um toque liga o produto, e outro desliga", () => {
    const onChange = renderCard();
    fireEvent.click(
      screen.getByRole("switch", { name: "Mostrar Vestido no catálogo" })
    );
    fireEvent.click(
      screen.getByRole("switch", { name: "Mostrar Blusa no catálogo" })
    );
    expect(onChange).toHaveBeenNthCalledWith(1, ["a"], true);
    expect(onChange).toHaveBeenNthCalledWith(2, ["b"], false);
  });

  it("cada linha é uma linha de lista com as iniciais do produto, como em Produtos", () => {
    renderCard();
    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.hasAttribute("data-list-block-row")).toBe(true);
      expect(row.querySelector("[data-row-initials]")).not.toBeNull();
    }
    expect(rows[0]?.querySelector("[data-row-initials]")?.textContent).toBe(
      "VE"
    );
  });

  it("não escreve mais o selo 'No catálogo' nem os dois rótulos de botão", () => {
    renderCard();
    expect(document.body.textContent).not.toContain("No catálogo");
    expect(screen.queryByRole("button", { name: RE_CATALOGO })).toBeNull();
  });
});

describe("Carregar mais leva o foco ao interruptor da primeira linha nova", () => {
  it("acha o interruptor quando a linha não tem botão nem link", () => {
    const list = document.createElement("ul");
    list.setAttribute("aria-label", "Produtos do catálogo");
    list.innerHTML =
      '<li><span role="switch" tabindex="0">um</span></li><li><span role="switch" tabindex="0">dois</span></li>';
    document.body.append(list);
    vi.useFakeTimers();
    const onClick = () => {
      const row = document.createElement("li");
      row.innerHTML = '<span role="switch" tabindex="0">três</span>';
      list.append(row);
    };
    render(
      <LoadMoreButton
        listLabel="Produtos do catálogo"
        onClick={onClick}
        shown={2}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Carregar mais" }));
    act(() => {
      vi.runAllTimers();
    });
    expect(document.activeElement).toBe(
      list.querySelector("li:nth-child(3) [role=switch]")
    );
    vi.useRealTimers();
    list.remove();
  });
});
