import { createRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ResultAlert, ResultNotice } from "./result-notice";

const noop = () => undefined;
const UNDO_BUTTON = /<button[^>]*>Desfazer<\/button>/;
const DESCRIPTION = /<div[^>]*data-slot="alert-description"[^>]*>/g;
const NATIVE_DISABLED = /\sdisabled(=|>)/;
const REGION = /<div[^>]*tabindex="-1"[^>]*>/;
const ALERT_ROOT = /<div[^>]*data-slot="alert"[^>]*>/;
const ID_ATTRIBUTE = /\sid=/;
const ROLE_ATTRIBUTE = /\srole=/;
const TITLE = /data-slot="alert-title"[^>]*>Sem conexão\.</;
const LONG_NAME = "a".repeat(100);

describe("ResultAlert with Desfazer", () => {
  it("says what was voided and offers Desfazer as a button", () => {
    const html = renderToStaticMarkup(
      <ResultAlert onUndo={noop} tone="success">
        Despesa “Panfletos” anulada.
      </ResultAlert>
    );
    expect(html).toContain("Despesa “Panfletos” anulada.");
    expect(html).toMatch(UNDO_BUTTON);
  });

  it("a failed Desfazer keeps the button beside the error, to try again", () => {
    const html = renderToStaticMarkup(
      <ResultAlert onUndo={noop} tone="error">
        A despesa não foi reativada.
      </ResultAlert>
    );
    expect(html).toContain("A despesa não foi reativada.");
    expect(html).toMatch(UNDO_BUTTON);
  });

  it("has no Desfazer for a notice that has nothing to give back", () => {
    const html = renderToStaticMarkup(
      <ResultAlert tone="success">Despesa reativada.</ResultAlert>
    );
    expect(html).not.toContain("Desfazer");
  });

  it("while it cannot run, Desfazer stays reachable and points at the reason", () => {
    const html = renderToStaticMarkup(
      <ResultAlert
        onUndo={noop}
        tone="success"
        undoDisabled
        undoReasonId="connection-required-text"
      >
        Despesa “Panfletos” anulada.
      </ResultAlert>
    );
    const button = html.match(UNDO_BUTTON)?.[0] ?? "";
    expect(button).toContain('aria-disabled="true"');
    expect(button).toContain('aria-describedby="connection-required-text"');
    expect(button).not.toMatch(NATIVE_DISABLED);
  });

  it("puts Desfazer beside the sentence, and down a line when it does not fit", () => {
    const html = renderToStaticMarkup(
      <ResultAlert onUndo={noop} tone="success">
        {LONG_NAME}
      </ResultAlert>
    );
    const description = html.match(DESCRIPTION)?.[0] ?? "";
    expect(description).toContain("flex flex-wrap items-center");
  });
});

describe("the notice of a result wraps what the person typed, at 320 px", () => {
  it.each([
    ["success", "Despesa “%s” anulada."],
    ["error", "A despesa “%s” não foi reativada."],
    ["warning", "Já existe um perfil chamado “%s” na lista."],
    ["offline", "Sem conexão para abrir “%s”."],
  ] as const)(
    "a %s alert with a long unbroken name wraps it at any point, with and without Desfazer",
    (tone, template) => {
      const text = template.replace("%s", LONG_NAME);
      for (const onUndo of [undefined, noop]) {
        const html = renderToStaticMarkup(
          <ResultAlert onUndo={onUndo} tone={tone}>
            {text}
          </ResultAlert>
        );
        const description = html.match(DESCRIPTION)?.[0] ?? "";
        expect(html).toContain(text);
        expect(description).toContain("[overflow-wrap:anywhere]");
        expect(description).toContain("min-w-0");
      }
    }
  );

  it("wraps every alert of the region: error with its retry, doubt, warning and notice", () => {
    const html = renderToStaticMarkup(
      <ResultNotice
        error={`Erro com ${LONG_NAME}.`}
        notice={`Aviso de ${LONG_NAME}.`}
        onRetryError={noop}
        regionRef={createRef()}
        uncertain={`Dúvida de ${LONG_NAME}.`}
        uncertainAction={{ label: "Fechar e conferir", onClick: noop }}
        warning={`Já existe ${LONG_NAME}.`}
      />
    );
    const descriptions = html.match(DESCRIPTION) ?? [];
    expect(descriptions).toHaveLength(4);
    for (const description of descriptions) {
      expect(description).toContain("[overflow-wrap:anywhere]");
      expect(description).toContain("min-w-0");
    }
  });
});

describe("the alert that takes the focus by code", () => {
  it.each(["success", "error", "warning", "offline"] as const)(
    "a %s alert with a ref is out of the Tab order and carries the focus ring",
    (tone) => {
      const html = renderToStaticMarkup(
        <ResultAlert ref={createRef()} tone={tone}>
          Feito.
        </ResultAlert>
      );
      const root = html.match(ALERT_ROOT)?.[0] ?? "";
      expect(root).toContain('tabindex="-1"');
      expect(root).toContain("focus-ring");
    }
  );

  it.each(["success", "error", "warning", "offline"] as const)(
    "a %s alert without a ref has no ring and no tabindex",
    (tone) => {
      const html = renderToStaticMarkup(
        <ResultAlert tone={tone}>Feito.</ResultAlert>
      );
      const root = html.match(ALERT_ROOT)?.[0] ?? "";
      expect(root).not.toContain("tabindex");
      expect(root).not.toContain("focus-ring");
    }
  );

  it("the alerts inside the region of a notice take no focus of their own", () => {
    const html = renderToStaticMarkup(
      <ResultNotice
        error="E."
        notice="N."
        regionRef={createRef()}
        uncertain="U."
        warning="W."
      />
    );
    const roots = html.match(new RegExp(ALERT_ROOT.source, "g")) ?? [];
    expect(roots).toHaveLength(4);
    for (const root of roots) {
      expect(root).not.toContain("tabindex");
      expect(root).not.toContain("focus-ring");
    }
  });
});

describe("the id of the alert", () => {
  it("with an id the alert root carries it, for a control that points at it", () => {
    const html = renderToStaticMarkup(
      <ResultAlert id="blocked-reason" tone="error">
        Já há uma cópia.
      </ResultAlert>
    );
    const root = html.match(ALERT_ROOT)?.[0] ?? "";
    expect(root).toContain('id="blocked-reason"');
  });

  it.each(["success", "error", "warning", "offline"] as const)(
    "a %s alert without an id has no id attribute",
    (tone) => {
      const html = renderToStaticMarkup(
        <ResultAlert tone={tone}>Feito.</ResultAlert>
      );
      const root = html.match(ALERT_ROOT)?.[0] ?? "";
      expect(root).not.toMatch(ID_ATTRIBUTE);
    }
  );
});

describe("ResultNotice", () => {
  it("draws nothing, not even the region, without a message", () => {
    expect(
      renderToStaticMarkup(
        <ResultNotice error={null} notice={null} regionRef={createRef()} />
      )
    ).toBe("");
  });

  it("is the region that takes the focus: out of the Tab order, with the ring of the alert", () => {
    const html = renderToStaticMarkup(
      <ResultNotice error={null} notice="Salvo." regionRef={createRef()} />
    );
    const region = html.match(REGION)?.[0] ?? "";
    expect(region).toContain("focus-ring");
    expect(region).toContain("rounded-lg");
  });

  it("keeps the retry of a failed read on its own line under the sentence", () => {
    const html = renderToStaticMarkup(
      <ResultNotice
        error="Não foi possível abrir o produto."
        onRetryError={noop}
        regionRef={createRef()}
      />
    );
    expect(html).toContain("grid justify-items-start gap-2");
    expect(html).toContain("Tentar novamente");
  });

  it("puts the link of the notice beside the sentence, before Desfazer", () => {
    const html = renderToStaticMarkup(
      <ResultNotice
        notice="Cliente cadastrado."
        noticeAction={{ label: "Cadastrar outro", onClick: noop }}
        onUndo={noop}
        regionRef={createRef()}
      />
    );
    expect(html.indexOf("Cadastrar outro")).toBeLessThan(
      html.indexOf("Desfazer")
    );
  });

  it("order: error, doubt, warning, notice", () => {
    const html = renderToStaticMarkup(
      <ResultNotice
        error="E."
        notice="N."
        regionRef={createRef()}
        uncertain="U."
        warning="W."
      />
    );
    const at = ["E.", "U.", "W.", "N."].map((text) => html.indexOf(text));
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });
});

describe("the ink of each tone", () => {
  it("a success is the sentence in ink on a card with its own border, not the muted default", () => {
    const html = renderToStaticMarkup(
      <ResultAlert tone="success">Feito.</ResultAlert>
    );
    const root = html.match(ALERT_ROOT)?.[0] ?? "";
    expect(root).toContain("border-foreground/15");
    expect(root).toContain("bg-card");
    expect(root).toContain("text-foreground");
  });

  it("the class of the caller joins the focus ring without replacing it", () => {
    const html = renderToStaticMarkup(
      <ResultAlert
        className="motion-full:animate-rise"
        ref={createRef()}
        tone="success"
      >
        Feito.
      </ResultAlert>
    );
    const root = html.match(ALERT_ROOT)?.[0] ?? "";
    expect(root).toContain("focus-ring");
    expect(root).toContain("motion-full:animate-rise");
  });
});

describe("the notice about the connection", () => {
  const draw = (announce?: boolean) =>
    renderToStaticMarkup(
      <ResultAlert announce={announce} tone="offline">
        Sem conexão.
      </ResultAlert>
    );

  it("is the warning with the cloud cut: the icon says the connection fell", () => {
    const html = draw();
    expect(html).toContain("lucide-cloud-off");
    expect(html).not.toContain("lucide-triangle-alert");
  });

  it("wears the warning colors, not the error's", () => {
    const root = draw().match(ALERT_ROOT)?.[0] ?? "";
    expect(root).toContain("border-warning/30");
    expect(root).not.toContain("border-destructive");
  });

  it("is a polite status: the connection going is not an interruption", () => {
    const root = draw().match(ALERT_ROOT)?.[0] ?? "";
    expect(root).toContain('role="status"');
    expect(root).not.toContain('role="alert"');
  });

  it("inside a region already announced it drops its own role", () => {
    const root = draw(false).match(ALERT_ROOT)?.[0] ?? "";
    expect(root).not.toMatch(ROLE_ATTRIBUTE);
  });

  it("the plain warning keeps the triangle, so the cloud is only for the connection", () => {
    const html = renderToStaticMarkup(
      <ResultAlert tone="warning">Já existe.</ResultAlert>
    );
    expect(html).toContain("lucide-triangle-alert");
    expect(html).not.toContain("lucide-cloud-off");
  });
});

describe("the notice about the connection with a title", () => {
  const draw = () =>
    renderToStaticMarkup(
      <ResultAlert title="Sem conexão." tone="offline">
        Pode vender.
      </ResultAlert>
    );

  it("draws the title between the cloud and the sentence, as a polite status", () => {
    const html = draw();
    expect(html).toMatch(ALERT_ROOT);
    expect(html).toContain('role="status"');
    const icon = html.indexOf("lucide-cloud-off");
    const title = html.indexOf('data-slot="alert-title"');
    const description = html.indexOf('data-slot="alert-description"');
    expect(icon).toBeGreaterThan(-1);
    expect(title).toBeGreaterThan(icon);
    expect(description).toBeGreaterThan(title);
    expect(html).toMatch(TITLE);
  });

  it("puts the sentence's id on a span and the stacked button under it", () => {
    const html = renderToStaticMarkup(
      <ResultAlert
        sentenceId="sentence"
        stacked={<button type="button">Tentar agora</button>}
        title="Sem conexão."
        tone="offline"
      >
        Pode vender.
      </ResultAlert>
    );
    expect(html).toContain('<span id="sentence">Pode vender.</span>');
    expect(html.indexOf("Pode vender.")).toBeLessThan(
      html.indexOf("Tentar agora")
    );
    expect(html).not.toContain('<div id="sentence"');
  });

  it("without a title the markup has no title part", () => {
    const html = renderToStaticMarkup(
      <ResultAlert tone="offline">Pode vender.</ResultAlert>
    );
    expect(html).not.toContain('data-slot="alert-title"');
  });
});
