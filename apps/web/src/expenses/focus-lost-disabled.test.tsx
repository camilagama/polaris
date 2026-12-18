// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { focusLater } from "../lib/focus";
import { useRefusalNoticeFocus } from "./feedback-focus";
import { useCommandRunner } from "./use-command-runner";

const conflict = () =>
  Object.assign(new Error("version_conflict"), {
    code: "CONFLICT",
    data: { reason: "version_conflict" },
    status: 409,
  });

interface Controls {
  confirm: () => void;
  refuse: () => Promise<unknown>;
}

function Harness({
  controls,
  lockOther,
}: {
  controls: Controls;
  lockOther: boolean;
}) {
  const runner = useCommandRunner();
  const notice = useRefusalNoticeFocus(runner.feedback);
  controls.refuse = () =>
    runner.run("save", "save", () => Promise.reject(conflict()));
  controls.confirm = runner.rereadConfirmer();
  return (
    <div>
      <button disabled={lockOther} type="button">
        Outro
      </button>
      <div ref={notice} role="alert" tabIndex={-1}>
        {runner.feedback?.text}
      </div>
    </div>
  );
}

const focusHadItsTurn = async () => {
  await new Promise<void>((done) => focusLater(done));
  await new Promise<void>((done) => focusLater(done));
};

afterEach(cleanup);

async function refuseThenLock(lockOther: boolean) {
  const controls: Controls = {
    confirm: () => undefined,
    refuse: () => Promise.resolve(),
  };
  const { rerender } = render(
    <Harness controls={controls} lockOther={false} />
  );
  await act(async () => {
    await controls.refuse();
  });
  await focusHadItsTurn();
  const alert = screen.getByRole("alert");
  expect(document.activeElement).toBe(alert);

  const other = screen.getByRole("button", { name: "Outro" });
  other.focus();
  expect(document.activeElement).toBe(other);
  rerender(<Harness controls={controls} lockOther={lockOther} />);
  expect(document.activeElement).toBe(other);
  const { confirm } = controls;
  act(() => {
    confirm();
  });
  await focusHadItsTurn();
  return { alert, other };
}

describe("a recusa completada pela releitura de um conflito", () => {
  it("toma o foco de um botão que ficou desligado, como o navegador o deixaria cair", async () => {
    const { alert, other } = await refuseThenLock(true);

    expect((other as HTMLButtonElement).disabled).toBe(true);
    expect(document.activeElement).toBe(alert);
  });

  it("deixa o foco onde a pessoa o pôs quando o botão dela segue ligado", async () => {
    const { other } = await refuseThenLock(false);

    expect(document.activeElement).toBe(other);
  });
});
