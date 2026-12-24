import { describe, expect, it } from "vitest";
import { byTag } from "./test-dom";
import { json, mount, OWNER, screenContext } from "./test-page";

/**
 * Configurações: every permission in its whole sentence, under its own heading and in the list the style sheet knows.
 */

const PERMISSIONS = [
  ["access_log:read", "Consultar o registro de acessos"],
  [
    "billing:operate",
    "Dar e encerrar liberações temporárias, cancelar a renovação e ver a janela de reembolso",
  ],
  ["billing:refund", "Reembolsar o período em vigor de uma loja"],
  ["operational_incident:read", "Ver as falhas de envio"],
  ["operational_incident:retry", "Reenviar um evento de uma falha de envio"],
  ["organization:classify", "Marcar e desmarcar uma loja como interna"],
  ["organization:diagnose", "Buscar lojas e ver como cada uma está"],
  ["organization:legal_hold", "Pôr e tirar a trava legal de uma loja"],
  [
    "organization:purge",
    "Agendar e cancelar o apagamento de uma loja e cuidar do aviso de encerramento",
  ],
  ["organization:suspend", "Suspender e reativar uma loja"],
  ["pii:reveal", "Revelar um dado pessoal de um cliente"],
  [
    "platform:read",
    "Ver o Início, o Funil de ativação e esta tela, Minha conta e permissões",
  ],
  [
    "platform_content:manage",
    "Pôr, ordenar e tirar as imagens da tela de entrada",
  ],
  ["privacy_case:manage", "Tratar atendimentos de privacidade"],
  ["support_case:manage", "Abrir, ver e fechar atendimentos de suporte"],
  [
    "tenant_access:grant",
    "Dar e encerrar o acesso temporário aos dados de uma loja",
  ],
  ["tenant_data:read", "Ver a lista de clientes de uma loja com acesso ativo"],
] as const;

const screen = () =>
  mount(
    [],
    json({ ...OWNER, capabilities: PERMISSIONS.map(([code]) => code) }),
    undefined,
    screenContext({ screen: "configuracoes" })
  );

describe("Configurações: the permissions", () => {
  it("says what each permission allows, whole", async () => {
    const { root } = await screen();

    expect(byTag(root, "li").map((item) => item.textContent)).toEqual(
      PERMISSIONS.map(([, words]) => words)
    );
  });

  it("puts the list right under the heading Permissões, with the class of its style", async () => {
    const { root } = await screen();

    const heading = byTag(root, "h3").find(
      (element) => element.textContent === "Permissões"
    );
    const siblings = heading?.parent?.children ?? [];
    const list =
      siblings[siblings.indexOf(heading as (typeof siblings)[number]) + 1];

    expect(list?.tagName).toBe("ul");
    expect(list?.getAttribute("class")).toBe("permissions");
  });
});
