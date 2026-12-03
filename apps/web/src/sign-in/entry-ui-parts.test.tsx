// @vitest-environment happy-dom
import {
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EntryMethods } from "./entry-methods";
import {
  ChallengeArea,
  challengeAlertId,
  EntryGate,
  EntryRetry,
  GoogleButton,
  PasswordInput,
} from "./entry-ui";
import {
  CHALLENGE_BLOCKED,
  CHALLENGE_CHECKING,
  CHALLENGE_INTERACTIVE,
  HIDE_PASSWORD_LABEL,
  PAGE_LOADING,
  PAGE_UNAVAILABLE,
  SHOW_PASSWORD_LABEL,
  TRY_AGAIN,
  TRYING_AGAIN,
} from "./password-texts";
import { GOOGLE_BUTTON, GOOGLE_BUTTON_PENDING } from "./sign-in-texts";
import type { Challenge } from "./turnstile";

const gate = vi.hoisted(() => ({
  methods: { state: "loading" } as EntryMethods,
  retry: vi.fn(),
}));

vi.mock("./entry-methods", () => ({
  useEntryMethods: () => ({ methods: gate.methods, retry: gate.retry }),
}));

type ChallengeState = Challenge["state"];

const ALERT_ID = challengeAlertId("form");

const challengeIn = (
  state: ChallengeState,
  retry: () => void = vi.fn()
): Challenge => ({
  containerRef: { current: null },
  getToken: vi.fn(() => Promise.resolve(null)),
  retry,
  state,
});

const area = (
  challenge: Challenge,
  props: { blockedText?: string; retry?: boolean } = {}
) => (
  <form>
    <ChallengeArea alertId={ALERT_ID} challenge={challenge} {...props} />
  </form>
);

const statusLine = () => screen.getByRole("status");

beforeEach(() => {
  gate.methods = { state: "loading" };
  gate.retry = vi.fn();
});

afterEach(() => {
  cleanup();
});

describe("ChallengeArea por estado", () => {
  it("idle: a linha de status existe e está vazia, sem alerta nem botão", () => {
    render(area(challengeIn("idle")));
    expect(statusLine().textContent).toBe("");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByText(CHALLENGE_INTERACTIVE)).toBeNull();
  });

  it("checking: o status diz que está confirmando", () => {
    render(area(challengeIn("checking")));
    expect(statusLine().textContent).toBe(CHALLENGE_CHECKING);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("interactive: a frase pedindo a ação aparece e o status continua vazio", () => {
    render(area(challengeIn("interactive")));
    expect(screen.getByText(CHALLENGE_INTERACTIVE)).toBeTruthy();
    expect(statusLine().textContent).toBe("");
    expect(screen.queryByText(CHALLENGE_CHECKING)).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a linha de status está sempre na árvore, para o leitor de tela anunciar quando ela chega", () => {
    const retry = vi.fn();
    const view = render(area(challengeIn("idle", retry)));
    const line = statusLine();
    view.rerender(area(challengeIn("checking", retry)));
    expect(statusLine()).toBe(line);
    expect(line.textContent).toBe(CHALLENGE_CHECKING);
  });

  it("blocked: o alerta com o texto de bloqueio leva o id do formulário e há o botão de tentar novamente", () => {
    render(area(challengeIn("blocked")));
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain(CHALLENGE_BLOCKED);
    expect(alert.id).toBe(ALERT_ID);
    expect(screen.getByRole("button", { name: TRY_AGAIN })).toBeTruthy();
  });

  it("blocked com blockedText: o alerta diz o texto da página, não o padrão", () => {
    render(area(challengeIn("blocked"), { blockedText: "outro" }));
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("outro");
    expect(alert.textContent).not.toContain(CHALLENGE_BLOCKED);
  });
});

describe("ChallengeArea: a nova tentativa", () => {
  it("apertar Tentar novamente pede o script uma vez e o botão passa a dizer que está tentando, sem aceitar outro toque", () => {
    const retry = vi.fn();
    const view = render(area(challengeIn("blocked", retry)));
    fireEvent.click(screen.getByRole("button", { name: TRY_AGAIN }));
    expect(retry).toHaveBeenCalledTimes(1);

    const trying = screen.getByRole("button", { name: TRYING_AGAIN });
    expect(trying.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(trying);
    expect(retry).toHaveBeenCalledTimes(1);

    view.rerender(area(challengeIn("loading", retry)));
    expect(screen.getByRole("alert")).toBeTruthy();
    const stillTrying = screen.getByRole("button", { name: TRYING_AGAIN });
    expect(stillTrying.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(stillTrying);
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("sem retry o alerta fica sozinho: uma recarga perderia o link", () => {
    render(area(challengeIn("blocked"), { retry: false }));
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("EntryGate", () => {
  const children = vi.fn((_: { google: boolean; siteKey: string | null }) => (
    <p>filho</p>
  ));
  const gateOf = (): ReactNode => (
    <EntryGate title="Entrar">{children}</EntryGate>
  );

  beforeEach(() => {
    children.mockClear();
  });

  it("enquanto os métodos carregam mostra Carregando e não chama os filhos", () => {
    gate.methods = { state: "loading" };
    render(gateOf());
    expect(screen.getByText(PAGE_LOADING)).toBeTruthy();
    expect(children).not.toHaveBeenCalled();
  });

  it("sem resposta mostra o aviso e o botão de tentar novamente chama o retry do hook", () => {
    gate.methods = { state: "unavailable" };
    render(gateOf());
    expect(screen.getByRole("alert").textContent).toContain(PAGE_UNAVAILABLE);
    expect(children).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: TRY_AGAIN }));
    expect(gate.retry).toHaveBeenCalledTimes(1);
  });

  it("com a senha desligada não desenha nada: o hook manda a pessoa para /entrar", () => {
    gate.methods = { state: "off" };
    const view = render(gateOf());
    expect(view.container.innerHTML).toBe("");
    expect(children).not.toHaveBeenCalled();
  });

  it("pronto entrega os filhos com google e siteKey", () => {
    gate.methods = { google: true, siteKey: "k", state: "ready" };
    render(gateOf());
    expect(screen.getByText("filho")).toBeTruthy();
    expect(children).toHaveBeenCalledWith(
      expect.objectContaining({ google: true, siteKey: "k" })
    );
    expect(screen.queryByText(PAGE_LOADING)).toBeNull();
  });
});

describe("PasswordInput", () => {
  const passwordField = (
    props: {
      error?: string | null;
      visible?: boolean;
      onToggle?: () => void;
    } = {}
  ) => (
    <PasswordInput
      autoComplete="current-password"
      error={props.error ?? null}
      id="senha"
      label="Senha"
      name="password"
      onChange={vi.fn()}
      onToggle={props.onToggle ?? vi.fn()}
      value="Atual123!"
      visible={props.visible ?? false}
    />
  );

  it("o botão de mostrar a senha diz o que fará e aponta para o campo, que fica como password", () => {
    render(passwordField({ visible: false }));
    const field = screen.getByLabelText("Senha");
    expect(field.getAttribute("type")).toBe("password");
    const toggle = screen.getByRole("button", { name: SHOW_PASSWORD_LABEL });
    expect(toggle.getAttribute("aria-controls")).toBe(field.id);
    expect(field.id).toBe("senha");
  });

  it("com a senha visível o campo vira texto e o botão diz Ocultar", () => {
    render(passwordField({ visible: true }));
    expect(screen.getByLabelText("Senha").getAttribute("type")).toBe("text");
    expect(
      screen.getByRole("button", { name: HIDE_PASSWORD_LABEL })
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: SHOW_PASSWORD_LABEL })
    ).toBeNull();
  });

  it("apertar o botão chama onToggle uma vez", () => {
    const onToggle = vi.fn();
    render(passwordField({ onToggle }));
    fireEvent.click(screen.getByRole("button", { name: SHOW_PASSWORD_LABEL }));
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it("com erro o campo é aria-invalid e o erro, de id <id>-error, está em aria-describedby", () => {
    render(passwordField({ error: "Senha errada." }));
    const field = screen.getByLabelText("Senha");
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(field.getAttribute("aria-describedby")).toContain("senha-error");
    expect(document.getElementById("senha-error")?.textContent).toContain(
      "Senha errada."
    );
  });

  it("sem erro o campo não é inválido nem cita um erro", () => {
    render(passwordField());
    const field = screen.getByLabelText("Senha");
    expect(field.getAttribute("aria-invalid")).toBeNull();
    expect(field.getAttribute("aria-describedby")).toBeNull();
  });

  it("o campo nunca bloqueia colar: o evento paste não é cancelado", () => {
    render(passwordField());
    const field = screen.getByLabelText("Senha");
    const paste = createEvent.paste(field);
    fireEvent(field, paste);
    expect(paste.defaultPrevented).toBe(false);
  });
});

describe("GoogleButton", () => {
  it("o clique chama onClick uma vez", () => {
    const onClick = vi.fn();
    render(<GoogleButton disabled={false} onClick={onClick} pending={false} />);
    const button = screen.getByRole("button", { name: GOOGLE_BUTTON });
    expect(button.getAttribute("aria-busy")).toBeNull();
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("pendente diz Abrindo o Google, fica aria-busy e não aceita um segundo clique", () => {
    const onClick = vi.fn();
    render(<GoogleButton disabled={false} onClick={onClick} pending />);
    const button = screen.getByRole("button", { name: GOOGLE_BUTTON_PENDING });
    expect(button.getAttribute("aria-busy")).toBe("true");
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("desligado não chama onClick", () => {
    const onClick = vi.fn();
    render(<GoogleButton disabled onClick={onClick} pending={false} />);
    fireEvent.click(screen.getByRole("button", { name: GOOGLE_BUTTON }));
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe("EntryRetry", () => {
  it("o botão Tentar novamente chama onClick ao ser apertado", () => {
    const onClick = vi.fn();
    render(<EntryRetry onClick={onClick} />);
    fireEvent.click(screen.getByRole("button", { name: TRY_AGAIN }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
