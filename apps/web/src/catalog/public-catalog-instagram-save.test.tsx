// @vitest-environment happy-dom
import type { PublicCatalogProfileReadModel } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { draftFromProfile, hasProfileChanges } from "./public-catalog-model";
import { ProfileForm, SwitchCard } from "./public-catalog-panels";

const none = () => undefined;
const noFeedback = { error: null, notice: null };
const RE_INSTAGRAM = /Instagram/;

const profile: PublicCatalogProfileReadModel = {
  description: null,
  instagram: "minhaloja",
  publicName: "Minha Loja",
  published: false,
  slug: "minha-loja",
  version: 1,
  whatsapp: null,
};

afterEach(cleanup);

function renderPage(instagram: string) {
  const draft = { ...draftFromProfile(profile), instagram };
  const changed = hasProfileChanges(draft, profile);
  render(
    <>
      <ProfileForm
        changed={changed}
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
      <SwitchCard
        canOpenSubscription
        changed={changed}
        feedback={noFeedback}
        online
        onToggle={none}
        pending={false}
        planBlocks={false}
        profile={profile}
        publicOrigin="https://catalogo.example"
        visibility="off"
      />
    </>
  );
}

describe("o Instagram colado com @ e maiúsculas sobre o perfil salvo", () => {
  it("não liga o Salvar nem trava o interruptor do catálogo", () => {
    renderPage("@MinhaLoja");
    expect(
      (screen.getByLabelText(RE_INSTAGRAM) as HTMLInputElement).value
    ).toBe("@MinhaLoja");

    const save = screen.getByRole("button", { name: "Salvar alterações" });
    expect(save.getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByText("Nada mudou para salvar.")).toBeTruthy();

    const toggle = screen.getByRole("button", { name: "Ligar catálogo" });
    expect(toggle.getAttribute("aria-disabled")).toBeNull();
    expect(
      screen.queryByText(
        "Salve o perfil antes de ligar ou desligar o catálogo."
      )
    ).toBeNull();
  });

  it("outro nome liga o Salvar e trava o interruptor", () => {
    renderPage("@outra");
    expect(
      screen
        .getByRole("button", { name: "Salvar alterações" })
        .getAttribute("aria-disabled")
    ).toBeNull();
    expect(
      screen.getByText("Salve o perfil antes de ligar ou desligar o catálogo.")
    ).toBeTruthy();
  });
});
