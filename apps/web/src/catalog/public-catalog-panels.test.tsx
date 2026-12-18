// @vitest-environment happy-dom
import type {
  ProductReadModel,
  PublicCatalogProfileReadModel,
} from "@polaris/contracts";
import {
  MAX_PUBLIC_DESCRIPTION_LENGTH,
  MAX_PUBLIC_NAME_LENGTH,
  MAX_SLUG_LENGTH,
  MIN_SLUG_LENGTH,
} from "@polaris/domain/catalog/public-catalog";
import { cleanup, render as draw } from "@testing-library/react";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import {
  blankProfileDraft,
  MAX_PUBLIC_CONTACT_LENGTH,
} from "./public-catalog-model";
import { ProductsCard, ProfileForm, SwitchCard } from "./public-catalog-panels";

const none = () => undefined;
const SAVED_IN_STATUS =
  /<div role="status"><div(?![^>]*role=)[^>]*data-slot="alert"[^>]*>.*Perfil salvo\./;
const REFUSED_IN_ALERT =
  /<div role="alert"><div(?![^>]*role=)[^>]*data-slot="alert"[^>]*>.*O perfil não foi salvo\./;
const PROFILE_SUPPORT_SENTENCE =
  /<p class="([^"]*)">\s*O que você digitar aqui é o que aparece\./;
const SUBMIT_LABEL = /<button[^>]*type="submit"[^>]*>([^<]*)<\/button>/;
const noFeedback = { error: null, notice: null };
// a button that is off for a reason on the screen: aria-disabled and the id of the reason, never `disabled`
const OFF_TURN_ON = /<button[^>]*aria-disabled="true"[^>]*>Ligar catálogo/;
const EMPTY_STATUS =
  /<div[^>]*role="status"[^>]*data-empty-state[^>]*>.*Você ainda não tem produtos ativos\./;
const OFF_SAVE = /<button[^>]*aria-disabled="true"[^>]*>Criar perfil/;
const DESCRIBED_BY_PLAN =
  /<button[^>]*aria-describedby="public-catalog-plan-notice"[^>]*>Ligar catálogo/;
const DESCRIBED_BY_SAVE_REASON =
  /<button[^>]*aria-describedby="public-profile-save-reason"[^>]*>Criar perfil/;

/** The tag of the input (or textarea) with this id, as drawn. */
function controlTag(markup: string, id: string): string {
  const tag = new RegExp(`<(?:input|textarea)[^>]*id="${id}"[^>]*>`).exec(
    markup
  );
  if (!tag) {
    throw new Error(`no control ${id}`);
  }
  return tag[0];
}
/** The tag of the switch of one product, as drawn. */
function switchTag(markup: string, name: string): string {
  const tag = new RegExp(
    `<[^>]*aria-label="Mostrar ${name} no catálogo"[^>]*>`
  ).exec(markup);
  if (!tag) {
    throw new Error(`no switch for ${name}`);
  }
  return tag[0];
}
const profile: PublicCatalogProfileReadModel = {
  description: null,
  instagram: null,
  publicName: "Loja da Ana",
  published: true,
  slug: "loja-da-ana",
  version: 2,
  whatsapp: null,
};
const product = (id: string, name: string): ProductReadModel => ({
  archivedAt: null,
  categoryId: null,
  createdAt: "2026-10-16T12:00:00.000Z",
  deletedAt: null,
  description: null,
  id,
  name,
  organizationId: "org",
  status: "active",
  updatedAt: "2026-10-16T12:00:00.000Z",
  version: 1,
});

describe("the catalog switch", () => {
  const render = (overrides: Partial<Parameters<typeof SwitchCard>[0]> = {}) =>
    renderToStaticMarkup(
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
        visibility="live"
        {...overrides}
      />
    );

  it("links to the public address only while the catalog is live", () => {
    expect(render()).toContain('href="https://catalogo.example/loja-da-ana"');
    expect(render()).toContain(
      'rel="noopener noreferrer" target="_blank">Abrir o catálogo<span class="sr-only"> (abre em outra aba)</span></a>'
    );
    expect(render()).toContain("Desligar catálogo");
    expect(render({ visibility: "off" })).not.toContain(
      "https://catalogo.example"
    );
  });

  it("explains a catalog that is on but outside the plan, and still lets it be turned off", () => {
    const html = render({ planBlocks: true, visibility: "waiting-plan" });
    expect(html).toContain("Seu plano não inclui o catálogo.");
    expect(html).toContain("Ver Assinatura");
    expect(html).toContain("Desligar catálogo");
  });

  it("does not offer the Subscription link to someone who cannot open it", () => {
    const html = render({
      canOpenSubscription: false,
      planBlocks: true,
      visibility: "waiting-plan",
    });
    expect(html).toContain("Seu plano não inclui o catálogo.");
    expect(html).not.toContain("Ver Assinatura");
  });

  it("asks for the profile first, and for it to be saved before switching", () => {
    expect(render({ profile: null, visibility: "off" })).toContain(
      "Salve o perfil para poder ligar"
    );
    expect(render({ changed: true })).toContain("Salve o perfil antes");
  });

  it("does not let a catalog that is off be turned on while the plan blocks it", () => {
    const html = render({
      planBlocks: true,
      profile: { ...profile, published: false },
      visibility: "off",
    });
    expect(html).toMatch(OFF_TURN_ON);
    expect(html).toMatch(DESCRIBED_BY_PLAN);
    expect(html).not.toContain('disabled=""');
  });
});

describe("the product list", () => {
  const products = [product("a", "Vestido"), product("b", "Blusa")];
  const render = (
    overrides: Partial<Parameters<typeof ProductsCard>[0]> = {}
  ) =>
    renderToStaticMarkup(
      <ProductsCard
        feedback={noFeedback}
        onChange={none}
        online
        pending={false}
        planBlocks={false}
        products={products}
        shown={new Set(["a"])}
        {...overrides}
      />
    );

  it("counts what is shown and gives each product one switch, on for the one in the catalog", () => {
    const html = render();
    expect(html).toContain("1 de 2 produtos no catálogo.");
    expect(html).not.toContain("escolhidos");
    expect(html).toContain('aria-label="Mostrar Vestido no catálogo"');
    expect(html).toContain('aria-label="Mostrar Blusa no catálogo"');
    expect(switchTag(html, "Vestido")).toContain('aria-checked="true"');
    expect(switchTag(html, "Blusa")).toContain('aria-checked="false"');
    // the badge and the two button labels that said the same thing are gone
    expect(html).not.toContain("No catálogo<");
    expect(html).not.toContain("Tirar do catálogo");
  });

  it("draws 50 products at a time, with Carregar mais, and counts with a thousands separator", () => {
    const many = Array.from({ length: 1248 }, (_, i) =>
      product(`p${i}`, `Peça ${i}`)
    );
    const html = render({ products: many, shown: new Set(["p0"]) });
    expect(html).toContain("1 de 1.248 produtos no catálogo.");
    expect(html.match(/aria-label="Mostrar [^"]* no catálogo"/g)).toHaveLength(
      50
    );
    expect(html).toContain("Peça 49<");
    expect(html).not.toContain("Peça 50<");
    expect(html).toContain("Carregar mais");
    expect(html).toContain('aria-label="Buscar produto"');
  });

  it("does not offer more when every product fits in one page", () => {
    expect(render()).not.toContain("Carregar mais");
  });

  it("says so when there are no products", () => {
    expect(render({ products: [], shown: new Set() })).toMatch(EMPTY_STATUS);
  });
});

describe("the profile form", () => {
  it("takes the limits of its fields and the rule of the address from the domain", () => {
    expect([
      MAX_PUBLIC_NAME_LENGTH,
      MAX_PUBLIC_DESCRIPTION_LENGTH,
      MIN_SLUG_LENGTH,
      MAX_SLUG_LENGTH,
    ]).toEqual([80, 280, 3, 40]);
    const html = renderToStaticMarkup(
      <ProfileForm
        changed={false}
        disabled={false}
        draft={blankProfileDraft}
        feedback={noFeedback}
        hasProfile={false}
        onChange={none}
        online
        onSlugEdited={none}
        onSubmit={none}
        pending={false}
        problem={null}
        slugEdited={false}
      />
    );
    for (const [id, limit] of [
      ["public-name", MAX_PUBLIC_NAME_LENGTH],
      ["public-slug", MAX_SLUG_LENGTH],
      ["public-description", MAX_PUBLIC_DESCRIPTION_LENGTH],
      ["public-whatsapp", MAX_PUBLIC_CONTACT_LENGTH],
      ["public-instagram", MAX_PUBLIC_CONTACT_LENGTH],
    ] as const) {
      expect(html).toMatch(
        new RegExp(
          `id="${id}"[^>]*maxLength="${limit}"|maxLength="${limit}"[^>]*id="${id}"`
        )
      );
    }
    expect(html).toContain(
      `${MIN_SLUG_LENGTH} a ${MAX_SLUG_LENGTH} letras minúsculas, números ou hífen.`
    );
    expect(html).toContain(
      `${MAX_PUBLIC_DESCRIPTION_LENGTH} caracteres restantes.`
    );
  });

  it("says only the rule of the address under the field, and keeps saving off until something changes", () => {
    const html = renderToStaticMarkup(
      <ProfileForm
        changed={false}
        disabled={false}
        draft={{ ...blankProfileDraft, slug: "loja-da-ana" }}
        feedback={noFeedback}
        hasProfile={false}
        onChange={none}
        online
        onSlugEdited={none}
        onSubmit={none}
        pending={false}
        problem={null}
        slugEdited
      />
    );
    expect(html).toContain("3 a 40 letras minúsculas, números ou hífen.");
    // the address of the store is written once, beside "Abrir o catálogo" (the switch block), not under the field
    expect(html).not.toContain("https://");
    expect(html).toMatch(OFF_SAVE);
    expect(html).toMatch(DESCRIBED_BY_SAVE_REASON);
    expect(html).toContain("Nada mudou para salvar.");
    expect(html).toContain("280 caracteres");
  });

  const renderForm = (
    overrides: Partial<Parameters<typeof ProfileForm>[0]> = {}
  ) =>
    renderToStaticMarkup(
      <ProfileForm
        changed
        disabled={false}
        draft={{ ...blankProfileDraft, publicName: "Loja", slug: "a" }}
        feedback={noFeedback}
        hasProfile={false}
        onChange={none}
        online
        onSlugEdited={none}
        onSubmit={none}
        pending={false}
        problem={null}
        slugEdited
        {...overrides}
      />
    );

  it("writes the characters left in the singular when one is left, and in the plural at 0 and at the limit", () => {
    const hintFor = (length: number) =>
      renderForm({
        draft: {
          ...blankProfileDraft,
          description: "a".repeat(length),
          publicName: "Loja",
          slug: "a",
        },
      });
    expect(hintFor(MAX_PUBLIC_DESCRIPTION_LENGTH - 1)).toContain(
      "1 caractere restante."
    );
    expect(hintFor(MAX_PUBLIC_DESCRIPTION_LENGTH - 1)).not.toContain(
      "1 caracteres"
    );
    expect(hintFor(MAX_PUBLIC_DESCRIPTION_LENGTH)).toContain(
      "0 caracteres restantes."
    );
    expect(hintFor(0)).toContain(
      `${MAX_PUBLIC_DESCRIPTION_LENGTH} caracteres restantes.`
    );
  });

  it("keeps the supporting sentence from leaving one word alone on its last line", () => {
    const html = renderForm();
    const sentence = PROFILE_SUPPORT_SENTENCE.exec(html);
    expect(sentence?.[1]?.split(" ")).toContain("text-pretty");
  });

  it("puts the error of the address under the address and ties it to the field (U-48)", () => {
    const html = renderForm({
      problem: { field: "slug", message: "Endereço inválido." },
    });
    expect(html).toContain('id="public-slug-error"');
    expect(html).toContain("Endereço inválido.");
    const slug = controlTag(html, "public-slug");
    expect(slug).toContain('aria-invalid="true"');
    expect(slug).toContain("public-slug-error");
    // the name is not marked
    expect(controlTag(html, "public-name")).not.toContain("aria-invalid");
  });

  it("says Criar perfil before the profile exists and Salvar alterações after it, and Salvando… while sending", () => {
    const button = (markup: string) => SUBMIT_LABEL.exec(markup)?.[1];
    expect(button(renderForm({ hasProfile: false }))).toBe("Criar perfil");
    expect(button(renderForm({ hasProfile: true }))).toBe("Salvar alterações");
    expect(button(renderForm({ hasProfile: false, pending: true }))).toBe(
      "Salvando…"
    );
    expect(button(renderForm({ hasProfile: true, pending: true }))).toBe(
      "Salvando…"
    );
  });

  it("shows the message of the save under the save button, in live regions that are always there (U-49)", () => {
    const quiet = renderForm();
    expect(quiet).toContain('<div role="status"></div>');
    expect(quiet).toContain('<div role="alert"></div>');
    const saved = renderForm({
      feedback: { error: null, notice: "Perfil salvo." },
    });
    expect(saved.indexOf("Criar perfil")).toBeLessThan(
      saved.indexOf("Perfil salvo.")
    );
    expect(saved).toMatch(SAVED_IN_STATUS);
    const refused = renderForm({
      feedback: { error: "O perfil não foi salvo.", notice: null },
    });
    expect(refused).toMatch(REFUSED_IN_ALERT);
  });
});

describe("the messages of the switch and of the products", () => {
  it("sit next to their own button, not at the top of the page (U-49)", () => {
    const html = renderToStaticMarkup(
      <SwitchCard
        canOpenSubscription
        changed={false}
        feedback={{ error: null, notice: "Catálogo ligado." }}
        online
        onToggle={none}
        pending={false}
        planBlocks={false}
        profile={profile}
        publicOrigin="https://catalogo.example"
        visibility="live"
      />
    );
    expect(html.indexOf("Desligar catálogo")).toBeLessThan(
      html.indexOf("Catálogo ligado.")
    );
  });
});

describe("without a connection (the shell's notice)", () => {
  // off with the notice's sentence as the reason, before the plan and "nothing changed"; never `disabled`
  const describedByConnection = (label: string) =>
    new RegExp(
      `<button[^>]*aria-describedby="connection-required-text"[^>]*>${label}`
    );
  const offButton = (label: string) =>
    new RegExp(`<button[^>]*aria-disabled="true"[^>]*>${label}`);

  it("keeps saving the profile off and reads the notice, even with changes", () => {
    const html = renderToStaticMarkup(
      <ProfileForm
        changed
        disabled
        draft={{ ...blankProfileDraft, publicName: "Loja", slug: "loja" }}
        feedback={noFeedback}
        hasProfile={false}
        onChange={none}
        online={false}
        onSlugEdited={none}
        onSubmit={none}
        pending={false}
        problem={null}
        slugEdited
      />
    );
    expect(html).toMatch(offButton("Criar perfil"));
    expect(html).toMatch(describedByConnection("Criar perfil"));
    expect(html).not.toContain("Nada mudou para salvar.");
  });

  it("keeps the switch off and reads the notice", () => {
    const html = renderToStaticMarkup(
      <SwitchCard
        canOpenSubscription
        changed={false}
        feedback={noFeedback}
        online={false}
        onToggle={none}
        pending={false}
        planBlocks={false}
        profile={{ ...profile, published: false }}
        publicOrigin="https://catalogo.example"
        visibility="off"
      />
    );
    expect(html).toMatch(offButton("Ligar catálogo"));
    expect(html).toMatch(describedByConnection("Ligar catálogo"));
  });

  it("keeps every product button off and reads the notice", () => {
    const html = renderToStaticMarkup(
      <ProductsCard
        feedback={noFeedback}
        onChange={none}
        online={false}
        pending={false}
        planBlocks={false}
        products={[product("a", "Vestido"), product("b", "Blusa")]}
        shown={new Set(["a"])}
      />
    );
    for (const label of ["Mostrar todos", "Tirar todos"]) {
      expect(html).toMatch(offButton(label));
      expect(html).toMatch(describedByConnection(label));
    }
    for (const name of ["Vestido", "Blusa"]) {
      const tag = switchTag(html, name);
      expect(tag).toContain('aria-disabled="true"');
      expect(tag).toContain('aria-describedby="connection-required-text"');
    }
    expect(html).not.toContain('disabled=""');
  });
});

interface Feedback {
  error: string | null;
  notice: string | null;
}

const PANELS: ReadonlyArray<
  readonly [string, (feedback: Feedback) => ReactElement]
> = [
  [
    "the profile form",
    (feedback) => (
      <ProfileForm
        changed
        disabled={false}
        draft={{ ...blankProfileDraft, publicName: "Loja", slug: "a" }}
        feedback={feedback}
        hasProfile={false}
        onChange={none}
        online
        onSlugEdited={none}
        onSubmit={none}
        pending={false}
        problem={null}
        slugEdited
      />
    ),
  ],
  [
    "the catalog switch",
    (feedback) => (
      <SwitchCard
        canOpenSubscription
        changed={false}
        feedback={feedback}
        online
        onToggle={none}
        pending={false}
        planBlocks={false}
        profile={profile}
        publicOrigin="https://catalogo.example"
        visibility="live"
      />
    ),
  ],
  [
    "the product list",
    (feedback) => (
      <ProductsCard
        feedback={feedback}
        onChange={none}
        online
        pending={false}
        planBlocks={false}
        products={[product("a", "Vestido")]}
        shown={new Set(["a"])}
      />
    ),
  ],
];

const MESSAGES = [
  ["status", { error: null, notice: "Feito." }, "Feito."],
  ["alert", { error: "Não foi.", notice: null }, "Não foi."],
] as const;

describe("the box of a command message", () => {
  afterEach(cleanup);

  const boxOf = (
    panel: (feedback: Feedback) => ReactElement,
    region: string,
    feedback: Feedback
  ) => {
    const { container } = draw(panel(feedback));
    const box = container.querySelector('[data-slot="alert"]');
    const holder = box?.parentElement;
    if (!(box && holder) || holder.getAttribute("role") !== region) {
      throw new Error(`no box in the ${region} region`);
    }
    return { box, holder };
  };

  for (const [name, panel] of PANELS) {
    for (const [region, feedback, text] of MESSAGES) {
      describe(`${name}, in the ${region} region`, () => {
        it("keeps its own top margin, as the empty region takes no room", () => {
          const { box } = boxOf(panel, region, feedback);
          expect(box.classList.contains("mt-2")).toBe(true);
          expect(box.textContent).toContain(text);
        });

        it("is not focusable and does not take the focus when it appears", () => {
          const { container, rerender } = draw(
            panel({ error: null, notice: null })
          );
          const button = container.querySelector("button");
          if (!button) {
            throw new Error("no button");
          }
          for (const live of ["status", "alert"]) {
            const quiet = container.querySelector(`div[role="${live}"]`);
            expect(quiet?.childElementCount).toBe(0);
          }
          button.focus();
          rerender(panel(feedback));
          const box = container.querySelector('[data-slot="alert"]');
          expect(box?.parentElement?.getAttribute("role")).toBe(region);
          expect(box?.hasAttribute("tabindex")).toBe(false);
          expect(document.activeElement).toBe(button);
        });

        it("leaves the announcement to the region around it, with no role of its own", () => {
          const { box, holder } = boxOf(panel, region, feedback);
          expect(box.hasAttribute("role")).toBe(false);
          expect(holder.querySelectorAll("[role]")).toHaveLength(0);
        });
      });
    }
  }
});
