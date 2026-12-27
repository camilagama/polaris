import type { ClosureNoticeDelivery } from "@polaris/db/privacy-maintenance";
import { CLOSURE_NOTICE_MILESTONES } from "@polaris/domain/organization/closure-deadlines";
import { describe, expect, it } from "vitest";
import {
  activationStoreName,
  renderActivationNoticeEmail,
} from "./activation/emails/activation-notice-email";
import {
  closureNoticeContent,
  renderClosureNoticeEmail,
} from "./privacy/closure-notice-email";

const ORIGIN = "https://app.exemplo.app";

// every control that can turn the direction of the text around it
const BIDI_CODES = [
  0x06_1c, 0x20_0e, 0x20_0f, 0x20_2a, 0x20_2b, 0x20_2c, 0x20_2d, 0x20_2e,
  0x20_66, 0x20_67, 0x20_68, 0x20_69,
];
const BIDI_CONTROLS = BIDI_CODES.map((code) => String.fromCodePoint(code));
const RIGHT_TO_LEFT = String.fromCodePoint(0x20_2e);

const EVERY_CONTROL = `Loja ${BIDI_CONTROLS.join("")}axe.exe`;
const ONLY_CONTROLS = BIDI_CONTROLS.join("");
const CONTROLS_AND_SPACES = `${RIGHT_TO_LEFT} \n${BIDI_CONTROLS.join(" ")}`;

// a family joined by U+200D, one accent composed and one decomposed
const FAMILY = "\u{1f468}\u200d\u{1f469}\u200d\u{1f467}\u200d\u{1f466}";
const FAMILY_AND_ACCENTS = `Ateliê ${FAMILY} Cafe\u0301`;

// the padding react-email writes after the preview has its own U+200E and U+200F, whatever the name
const PREVIEW_PADDING = "\u00a0\u200c\u200b\u200d\u200e\u200f\ufeff";

function withoutPreviewPadding(html: string): string {
  return html.replaceAll(PREVIEW_PADDING, "").replaceAll("<!-- -->", "");
}

function flat(value: string): string {
  return value.replaceAll(/\s+/g, " ");
}

function expectNoControl(parts: readonly string[], label: string) {
  for (const part of parts) {
    for (const control of BIDI_CONTROLS) {
      expect(
        part.includes(control),
        `${label}: U+${control.codePointAt(0)?.toString(16)}`
      ).toBe(false);
    }
  }
}

function notice(
  overrides: Partial<ClosureNoticeDelivery>
): ClosureNoticeDelivery {
  return {
    deletableFrom: new Date("2027-01-18T03:00:00.000Z"),
    deletionDate: "2027-01-18",
    dueAt: new Date("2027-01-11T03:00:00.000Z"),
    milestone: "d7",
    noticeId: "0199f0aa-2b3c-7d4e-8f90-123456789abc",
    organizationId: "org_store_name",
    organizationName: "Loja de Teste",
    purgeFrom: new Date("2027-02-03T03:00:00.000Z"),
    recoverUntil: new Date("2026-11-19T12:00:00.000Z"),
    reissue: 0,
    requestedAt: new Date("2026-10-20T12:00:00.000Z"),
    timeZone: "America/Sao_Paulo",
    userId: "user_owner",
    ...overrides,
  };
}

async function closureEmail(delivery: ClosureNoticeDelivery) {
  const content = closureNoticeContent(delivery);
  const message = await renderClosureNoticeEmail(delivery, ORIGIN);
  return { content, message };
}

describe.each(CLOSURE_NOTICE_MILESTONES)(
  "o nome da loja no e-mail de encerramento: %s",
  (milestone) => {
    it("sai sem os controles de direção no assunto, na prévia, no HTML e no texto puro", async () => {
      const { content, message } = await closureEmail(
        notice({ milestone, organizationName: EVERY_CONTROL })
      );
      const html = withoutPreviewPadding(message.html);

      expectNoControl(
        [
          content.subject,
          content.preview,
          content.heading,
          ...content.paragraphs,
          message.subject,
          html,
          message.text,
        ],
        milestone
      );
      expect(message.subject).toContain("da sua loja Loja axe.exe no Polaris");
      expect(content.preview).toContain("loja Loja axe.exe");
      expect(flat(html)).toContain("loja Loja axe.exe");
      expect(flat(message.text)).toContain("loja Loja axe.exe");
    });

    it.each([
      ["só controles", ONLY_CONTROLS],
      ["controles e espaços", CONTROLS_AND_SPACES],
    ])("sai como veio quando o nome é %s", async (_label, organizationName) => {
      const { content, message } = await closureEmail(
        notice({ milestone, organizationName })
      );

      expect(message.subject).toContain(
        `da sua loja ${organizationName.replaceAll(/\s+/g, " ").trim()} no Polaris`
      );
      expect(content.preview).toContain(`loja ${organizationName}`);
    });

    it("mantém emoji de família e acentos como vieram", async () => {
      const { content, message } = await closureEmail(
        notice({ milestone, organizationName: FAMILY_AND_ACCENTS })
      );

      expect(message.subject).toContain(
        `da sua loja ${FAMILY_AND_ACCENTS} no Polaris`
      );
      expect(content.preview).toContain(`loja ${FAMILY_AND_ACCENTS}`);
      expect(flat(message.text)).toContain(`loja ${FAMILY_AND_ACCENTS}`);
    });

    it("mantém a quebra de linha no corpo e uma linha só no assunto", () => {
      const content = closureNoticeContent(
        notice({
          milestone,
          organizationName: `Loja ${RIGHT_TO_LEFT} \nAurora`,
        })
      );

      expect(content.preview).toContain("loja Loja  \nAurora");
      expect(content.subject).toContain("da sua loja Loja Aurora no Polaris");
    });
  }
);

describe("o nome da loja na ativação", () => {
  it.each([ONLY_CONTROLS, CONTROLS_AND_SPACES])(
    "continua recusado quando não sobra nada",
    (store) => {
      expect(() => activationStoreName(store)).toThrow(
        "activation_notice_store_missing"
      );
    }
  );

  it("mantém emoji de família e acentos como vieram", async () => {
    const message = await renderActivationNoticeEmail({
      appBaseUrl: ORIGIN,
      store: FAMILY_AND_ACCENTS,
      supportEmail: "suporte@exemplo.app",
      unsubscribeToken: "dXNlcl9hdXJvcmE.c2lnbmF0dXJlLW5vdC1yZWFs",
      variant: "a1",
    });

    expect(flat(message.text)).toContain(
      `A loja ${FAMILY_AND_ACCENTS} já está criada.`
    );
  });
});
