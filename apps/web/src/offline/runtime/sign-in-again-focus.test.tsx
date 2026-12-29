// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";
import { settleLateRead } from "../../lib/late-read-test-support";
import type { EntryMethods } from "../../sign-in/entry-methods";
import {
  CHANGE_BUTTON,
  CHANGE_RECENT_BUTTON,
} from "../../sign-in/password-texts";
import type { BlockedWorkspace } from "../logout-guard";
import { SESSION_OLD_PANEL } from "./devices-model";
import type { LogoutFlowResult } from "./logout-flow";

const flow = vi.hoisted(() => ({
  discardAndLeave: vi.fn(),
  startLogout: vi.fn(),
}));
const postAuth = vi.hoisted(() => vi.fn());
const dependencies = vi.hoisted(() => vi.fn());

vi.mock("../../lib/orpc", () => ({ orpcClient: {} }));
vi.mock("../../sign-in/password-model", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../sign-in/password-model")>()),
  postAuth,
}));
vi.mock("../../sign-in/entry-methods", () => ({
  useEntryMethods: () => ({
    methods: { state: "loading" } satisfies EntryMethods,
    retry: vi.fn(),
  }),
}));
vi.mock("./runtime-context", () => ({
  useOfflineRuntime: () => ({}),
}));
vi.mock("./logout-dependencies", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./logout-dependencies")>()),
  logoutDependencies: dependencies,
}));
vi.mock("./logout-flow", () => flow);

const { ListSection } = await import("./devices-page");
const { ChangePasswordForm } = await import(
  "../../sign-in/change-password-page"
);

const workspace: BlockedWorkspace = {
  attention: { items: [], waitingBehind: 0 },
  label: "Loja Centro",
  pending: 2,
  reason: "offline",
  sending: 0,
  total: 2,
};
const DISCARD_PHRASE = /Isto apaga 2 alterações/;
const BLOCKED: LogoutFlowResult = { blocked: [workspace], status: "blocked" };

interface Screen {
  mount: () => void | Promise<void>;
  name: string;
  trigger: string;
}

const devicesScreen: Screen = {
  mount: () => {
    render(
      <ListSection
        actionError={null}
        busy={false}
        confirming={null}
        devices={[]}
        endOtherSessions={false}
        loadFailed={null}
        loading={false}
        notice={null}
        offline={false}
        onAsk={vi.fn()}
        onCancel={vi.fn()}
        onChoose={vi.fn()}
        onDismiss={vi.fn()}
        online
        onRetry={vi.fn()}
        onRevoke={vi.fn()}
        panel={SESSION_OLD_PANEL}
        recognition={null}
        rows={[]}
      />
    );
  },
  name: "Aparelhos",
  trigger: "Entrar de novo",
};

const passwordScreen: Screen = {
  mount: async () => {
    postAuth.mockResolvedValueOnce({
      body: null,
      code: "fresh_session_required",
      status: 403,
    });
    render(<ChangePasswordForm />);
    for (const [name, value] of [
      ["current-password", "Atual123!"],
      ["new-password", "Nova12345!"],
    ]) {
      fireEvent.change(
        document.querySelector(`input[name="${name}"]`) as HTMLInputElement,
        { target: { value } }
      );
    }
    await settleLateRead(() =>
      fireEvent.click(screen.getByRole("button", { name: CHANGE_BUTTON }))
    );
  },
  name: "Trocar senha",
  trigger: CHANGE_RECENT_BUTTON,
};

async function click(target: HTMLElement) {
  act(() => {
    target.focus();
  });
  await settleLateRead(() => target.click());
}

function deferred() {
  let resolve: (value: LogoutFlowResult) => void = () => undefined;
  const promise = new Promise<LogoutFlowResult>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function answer(
  pending: ReturnType<typeof deferred>,
  result: LogoutFlowResult
) {
  await settleLateRead(() => pending.resolve(result));
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const panelBox = () => screen.getByRole("alertdialog").parentElement;

// the browser lets go of a control that turns disabled; happy-dom keeps the focus on it and ignores `blur` on it
function letGo() {
  const active = document.activeElement as HTMLButtonElement;
  const { disabled } = active;
  active.disabled = false;
  active.blur();
  active.disabled = disabled;
}

function askLettingGo(pending: ReturnType<typeof deferred>) {
  flow.startLogout.mockImplementationOnce(() => {
    letGo();
    return pending.promise;
  });
}

async function openPanel(target: Screen) {
  await target.mount();
  const trigger = button(target.trigger);
  const asking = deferred();
  askLettingGo(asking);
  await click(trigger);
  expect(document.activeElement).toBe(document.body);
  await answer(asking, BLOCKED);
  return trigger;
}

beforeEach(() => {
  flow.discardAndLeave.mockReset();
  flow.startLogout.mockReset();
  postAuth.mockReset();
  dependencies.mockReset().mockResolvedValue({});
});

afterEach(() => {
  cleanup();
});

describe.each([devicesScreen, passwordScreen])(
  "$name: o foco acompanha o painel do trabalho não enviado",
  (target) => {
    it("o painel recebe o foco quando abre", async () => {
      await openPanel(target);
      expect(document.activeElement).toBe(panelBox());
    });

    it("Tentar enviar novamente com a saída em curso deixa o foco na caixa do painel", async () => {
      await openPanel(target);
      const retry = deferred();
      flow.startLogout.mockReturnValueOnce(retry.promise);
      await click(button("Tentar enviar novamente"));

      expect(document.activeElement).toBe(panelBox());

      await answer(retry, BLOCKED);
      expect(document.activeElement).toBe(panelBox());
    });

    it("Descartar e sair confirmado deixa o foco na caixa, e a falha devolve o foco ao botão que pediu", async () => {
      const trigger = await openPanel(target);
      await click(button("Descartar e sair…"));
      const confirm = screen.getByRole("group", { name: DISCARD_PHRASE });
      expect(document.activeElement).toBe(confirm);
      fireEvent.keyDown(confirm, { key: "Enter" });
      fireEvent.keyUp(confirm, { key: "Enter" });
      expect(flow.discardAndLeave).not.toHaveBeenCalled();

      const discarding = deferred();
      flow.discardAndLeave.mockReturnValueOnce(discarding.promise);
      await click(button("Descartar e sair"));
      expect(flow.discardAndLeave).toHaveBeenCalledTimes(1);
      expect(document.activeElement).toBe(panelBox());

      await answer(discarding, { status: "sign_out_failed" });
      expect(screen.queryByRole("alertdialog")).toBeNull();
      expect(document.activeElement).toBe(trigger);
    });

    it("falha ao sair logo no primeiro pedido devolve o foco ao botão que pediu", async () => {
      await target.mount();
      const trigger = button(target.trigger);
      const asking = deferred();
      askLettingGo(asking);
      await click(trigger);
      expect(document.activeElement).toBe(document.body);
      await answer(asking, { status: "sign_out_failed" });

      expect(document.activeElement).toBe(trigger);
    });

    it("a fila que não abre devolve o foco ao botão que pediu", async () => {
      await target.mount();
      const trigger = button(target.trigger) as HTMLButtonElement;
      let open: (deps: null) => void = () => undefined;
      dependencies.mockReturnValueOnce(
        new Promise<null>((done) => {
          open = done;
        })
      );
      await click(trigger);
      expect(trigger.disabled).toBe(true);
      act(letGo);
      expect(document.activeElement).toBe(document.body);

      await settleLateRead(() => open(null));

      expect(trigger.disabled).toBe(false);
      expect(document.activeElement).toBe(trigger);
      expect(flow.startLogout).not.toHaveBeenCalled();
    });

    it("falha ao sair que chega com o foco em outro controle não o move", async () => {
      await target.mount();
      const trigger = button(target.trigger);
      const other = document.createElement("button");
      other.textContent = "Outro controle";
      document.body.append(other);
      onTestFinished(() => other.remove());
      const asking = deferred();
      askLettingGo(asking);
      await click(trigger);
      expect(document.activeElement).toBe(document.body);
      act(() => other.focus());
      await answer(asking, { status: "sign_out_failed" });

      expect(document.activeElement).toBe(other);
    });

    it("Ficar conectado devolve o foco ao botão que pediu a saída", async () => {
      const trigger = await openPanel(target);
      await click(button("Ficar conectado"));

      expect(screen.queryByRole("alertdialog")).toBeNull();
      expect(document.activeElement).toBe(trigger);
    });
  }
);
