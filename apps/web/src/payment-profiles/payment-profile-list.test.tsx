import type { PaymentProfileReadModel } from "@polaris/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ hidden: false }));

vi.mock("@/lib/hidden-values", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/hidden-values")>()),
  useHiddenValues: () => [state.hidden, () => undefined],
}));

const { PaymentProfileList } = await import("./payment-profile-list");

const AT = "2026-10-30T12:00:00.000Z";
const NO_FEE = { fixedAmount: null, mode: "none", percentage: null } as const;
const AMOUNT = /R\$\s?\d/;
const HEADING = /<h2[^>]*>Formas de receber cadastradas<\/h2>/;

const PROFILE: PaymentProfileReadModel = {
  archivedAt: null,
  createdAt: AT,
  id: "0199c2d0-0000-7000-8000-000000000001",
  name: "Maquininha",
  organizationId: "0199c2d0-0000-7000-8000-00000000a001",
  rules: [
    {
      anticipationFee: NO_FEE,
      expectedSettlementDays: 1,
      id: "0199c2d0-0000-7000-8000-000000000002",
      installmentPlan: null,
      installments: null,
      method: "debit_card",
      processingFee: {
        fixedAmount: "0.50",
        mode: "fixed_and_percentage",
        percentage: "0.99",
      },
    },
  ],
  status: "active",
  updatedAt: AT,
  version: 1,
};

const none = () => undefined;
const render = () =>
  renderToStaticMarkup(
    <PaymentProfileList
      hasAnyProfile
      includeArchived={false}
      loadError={null}
      loading={false}
      notLoaded={false}
      onChangeLifecycle={none}
      onEdit={none}
      onIncludeArchivedChange={none}
      online
      onRetry={none}
      pending={false}
      profiles={[PROFILE]}
    />
  );

describe("PaymentProfileList, the fixed fee of a rule", () => {
  beforeEach(() => {
    state.hidden = false;
  });

  it("writes the amount as it is while the values show", () => {
    expect(render()).toContain("R$ 0,50");
  });

  it("masks the amount and keeps the percent while the values are hidden", () => {
    state.hidden = true;
    const html = render();
    expect(html).not.toMatch(AMOUNT);
    expect(html).toContain("0,99%");
    expect(html).toContain("valor escondido");
  });
});

const SINGLE_TILE = /data-row-tile=""[^>]*><svg[^>]*lucide-credit-card/;
const BADGE = /data-slot="badge" data-variant="([a-z]+)"[^>]*>([^<]*)</;
const WALLET_TILE = /data-row-tile=""[^>]*><svg[^>]*lucide-wallet/;

describe("PaymentProfileList, the row of a profile", () => {
  const renderOf = (profile: PaymentProfileReadModel) =>
    renderToStaticMarkup(
      <PaymentProfileList
        hasAnyProfile
        includeArchived={false}
        loadError={null}
        loading={false}
        notLoaded={false}
        onChangeLifecycle={none}
        onEdit={none}
        onIncludeArchivedChange={none}
        online
        onRetry={none}
        pending={false}
        profiles={[profile]}
      />
    );

  it("reads name, count, state and then the action (the menu of an active profile, Restaurar of an archived one), with the state as a word in the badge", () => {
    for (const status of ["active", "archived"] as const) {
      const html = renderOf({ ...PROFILE, status });
      const word = status === "active" ? "Ativo" : "Arquivado";
      expect(html).toContain(`>${word}</span>`);
      const order = [
        html.indexOf(">Maquininha<"),
        html.indexOf(">1 regra<"),
        html.indexOf(`>${word}<`),
        html.indexOf(
          status === "active"
            ? "Mais ações para Maquininha"
            : "Restaurar forma de receber Maquininha"
        ),
      ];
      expect(order).not.toContain(-1);
      expect(order).toEqual([...order].sort((x, y) => x - y));
    }
  });

  it.each([
    ["active", "outline", "Ativo"],
    ["archived", "secondary", "Arquivado"],
  ] as const)("draws %s with the %s badge", (status, variant, text) => {
    const badge = BADGE.exec(renderOf({ ...PROFILE, status }));
    expect(badge?.slice(1)).toEqual([variant, text]);
  });

  it("draws the tile as decoration, with the icon of the only method or the wallet for several", () => {
    const single = renderOf(PROFILE);
    expect(single).toMatch(SINGLE_TILE);
    const [rule] = PROFILE.rules;
    if (!rule) {
      throw new Error("the fixture has a rule");
    }
    const several = renderOf({
      ...PROFILE,
      rules: [rule, { ...rule, id: "r2", method: "pix" }],
    });
    expect(several).toMatch(WALLET_TILE);
    expect(single).toContain('aria-hidden="true"');
  });
});

describe("PaymentProfileList, the line of the filter and the (i) in every state", () => {
  const ABOUT = 'aria-label="Sobre Formas de receber"';
  const NEW_BUTTON = <button type="button">Nova forma de receber</button>;
  const renderState = (
    props: Partial<Parameters<typeof PaymentProfileList>[0]>
  ) =>
    renderToStaticMarkup(
      <PaymentProfileList
        action={NEW_BUTTON}
        hasAnyProfile
        includeArchived={false}
        loadError={null}
        loading={false}
        notLoaded={false}
        onChangeLifecycle={none}
        onEdit={none}
        onIncludeArchivedChange={none}
        online
        onRetry={none}
        pending={false}
        profiles={[PROFILE]}
        {...props}
      />
    );
  const STATES: ReadonlyArray<
    readonly [string, Partial<Parameters<typeof PaymentProfileList>[0]>]
  > = [
    ["com perfis", {}],
    ["carregando", { loading: true, profiles: [] }],
    ["só arquivados escondidos", { profiles: [] }],
    ["nenhum perfil cadastrado", { hasAnyProfile: false, profiles: [] }],
    ["lista não carregada", { notLoaded: true, profiles: [] }],
    ["erro de leitura", { loadError: "Falhou.", profiles: [] }],
  ];

  it.each(STATES)(
    "%s: o (i) aparece uma vez, no cabeçalho de Formas de receber cadastradas",
    (_name, props) => {
      const html = renderState(props);
      expect(html.split(ABOUT)).toHaveLength(2);
      expect(html.split("<h2")).toHaveLength(2);
      expect(html.indexOf("Formas de receber cadastradas")).toBeGreaterThan(-1);
      expect(html.indexOf(ABOUT)).toBeGreaterThan(
        html.indexOf("Formas de receber cadastradas")
      );
    }
  );

  it.each(STATES)(
    "%s: o título é um h2 à vista, ouvido uma vez, e o (i) fica no mesmo contêiner dele",
    (_name, props) => {
      const html = renderState(props);
      const heading = html.match(HEADING);
      expect(heading?.[0]).toBeDefined();
      expect(heading?.[0]).not.toContain("sr-only");
      expect(html.split("Formas de receber cadastradas")).toHaveLength(2);
      const row = html.slice(html.lastIndexOf("<div", html.indexOf("<h2")));
      expect(row.indexOf(ABOUT)).toBeGreaterThan(row.indexOf("</h2>"));
      expect(row.slice(row.indexOf("</h2>"), row.indexOf(ABOUT))).not.toContain(
        "</div>"
      );
    }
  );

  it.each(STATES)(
    "%s: Nova forma de receber fica na mesma linha de Incluir arquivados, depois dele",
    (_name, props) => {
      const html = renderState(props);
      expect(html.indexOf("Incluir arquivados")).toBeLessThan(
        html.indexOf("Nova forma de receber")
      );
      const between = html.slice(
        html.indexOf("Incluir arquivados"),
        html.indexOf("Nova forma de receber")
      );
      expect(between.match(/<div/g) ?? []).toHaveLength(0);
    }
  );

  it("carregando usa a ProfileRowSkeleton, não a linha genérica", () => {
    const html = renderState({ loading: true, profiles: [] });
    expect(html).toContain('data-slot="profile-row-skeleton"');
    expect(html).not.toContain('data-slot="row-skeleton"');
  });

  it("sem forma ativa o bloco não reserva a linha da contagem", () => {
    const html = renderState({ profiles: [] });
    expect(html).toContain("Nenhuma forma de receber ativa.");
    expect(html).not.toContain("data-list-count");
  });

  it("sem action (o celular, onde o botão fica sob o título) a linha só tem o filtro", () => {
    const html = renderState({ action: undefined });
    expect(html).not.toContain("Nova forma de receber");
    expect(html).toContain("Incluir arquivados");
  });
});

describe("PaymentProfileList, o carregando", () => {
  const loadingHtml = () =>
    renderToStaticMarkup(
      <PaymentProfileList
        hasAnyProfile
        includeArchived={false}
        loadError={null}
        loading
        notLoaded={false}
        onChangeLifecycle={none}
        onEdit={none}
        onIncludeArchivedChange={none}
        online
        onRetry={none}
        pending={false}
        profiles={[]}
      />
    );

  it("desenha a ProfileRowSkeleton as 3 vezes que a ListBlock desenha por padrão", () => {
    const html = loadingHtml();
    expect(html.match(/data-slot="profile-row-skeleton"/g) ?? []).toHaveLength(
      3
    );
    expect(html).not.toContain('data-slot="row-skeleton"');
  });

  it("não desenha contagem no cabeçalho enquanto carrega", () => {
    const html = loadingHtml();
    expect(html).not.toContain("data-list-count");
    expect(html).toContain("Formas de receber cadastradas");
  });
});

describe("PaymentProfileList, o prazo de recebimento", () => {
  const withDays = (days: number | null) => {
    const [rule] = PROFILE.rules;
    if (!rule) {
      throw new Error("the fixture has a rule");
    }
    return renderToStaticMarkup(
      <PaymentProfileList
        hasAnyProfile
        includeArchived={false}
        loadError={null}
        loading={false}
        notLoaded={false}
        onChangeLifecycle={none}
        onEdit={none}
        onIncludeArchivedChange={none}
        online
        onRetry={none}
        pending={false}
        profiles={[
          {
            ...PROFILE,
            rules: [{ ...rule, expectedSettlementDays: days }],
          },
        ]}
      />
    );
  };

  it.each([
    [1, "1", " dia"],
    [30, "30", " dias"],
    [null, "", "não informado"],
  ] as const)(
    "%s dia(s) aparece como um texto só: %s%s",
    (days, digits, unit) => {
      const figure = digits
        ? `<span[^>]*data-figure[^>]*>${digits}</span>`
        : "";
      expect(withDays(days)).toMatch(
        new RegExp(`<dt[^>]*>Recebimento</dt><dd[^>]*>${figure}${unit}</dd>`)
      );
    }
  );
});
