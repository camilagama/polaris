// @vitest-environment happy-dom
import type { SaleDetailReadModel } from "@polaris/contracts";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getSale = vi.fn();
const cancelSale = vi.fn();
const returnSale = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    customer: { get: vi.fn(), list: vi.fn() },
    sale: {
      cancel: (input: unknown) => cancelSale(input),
      get: (input: unknown) => getSale(input),
      getCustomerLink: vi.fn().mockResolvedValue({
        current: { customerId: null, version: 0 },
        history: [],
        saleId: "00000000-0000-4000-8000-000000000070",
      }),
      return: (input: unknown) => returnSale(input),
    },
  },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

import { StaticOrganizationProvider } from "../lib/current-organization";
import {
  cancelUnreadMessage,
  mapCancelError,
  noticeAfterUnreadRead,
  type OperationFailure,
} from "./sale-cancellation-model";
import { SaleDetailPage } from "./sale-detail-page";
import { mapReturnError, returnUnreadMessage } from "./sale-return-model";

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const SALE_ID = "00000000-0000-4000-8000-000000000070";
const ITEM_LABEL = "Camiseta · Azul / M";
const ACTIONS_MENU = { name: /^Ações/ };
const CANCEL_SALE = { name: "Cancelar venda" };
const REGISTER_RETURN = { name: "Registrar devolução" };
const RETURNED_FIELD = { name: `Devolver agora: ${ITEM_LABEL} (até 2)` };
const LONG_JOURNEY = 20_000;
const RELOADED = "Recarregamos os dados";
const LOAD_ERROR = "Não foi possível carregar a venda";
const READ_FAILED = "leitura falhou";

const ALREADY_CANCELLED_FULL =
  "Esta venda já foi cancelada. Recarregamos os dados para mostrar o cancelamento registrado.";
const ALREADY_CANCELLED_SHORT = "Esta venda já foi cancelada.";
const HAS_RETURNS_FULL =
  "Esta venda já tem devoluções e não pode ser cancelada por inteiro. Recarregamos os dados para mostrar as devoluções.";
const HAS_RETURNS_SHORT =
  "Esta venda já tem devoluções e não pode ser cancelada por inteiro.";
const STATE_CHANGED_FULL =
  "O estado da venda mudou. Recarregamos os dados; revise e tente novamente.";
const STATE_CHANGED_SHORT =
  "O estado da venda mudou. Revise e tente novamente.";
const EXCEEDS_FULL =
  "Uma das quantidades está acima do disponível para devolução. Recarregamos os dados; ajuste as quantidades e tente novamente.";
const EXCEEDS_SHORT =
  "Uma das quantidades está acima do disponível para devolução. Ajuste as quantidades e tente novamente.";
const NOT_RETURNABLE_FULL =
  "Esta venda foi cancelada e não pode receber devoluções. Recarregamos os dados.";
const NOT_RETURNABLE_SHORT =
  "Esta venda foi cancelada e não pode receber devoluções.";

const refusal = (code: string, reason?: string) =>
  Object.assign(new Error(reason ?? code), {
    code,
    data: reason === undefined ? undefined : { reason },
  });

const PIX = {
  amount: "100.00",
  anticipationFee: {
    amount: "0.00",
    fixedAmount: null,
    mode: "not_applicable",
    percentage: null,
  },
  anticipationRequested: false,
  expectedSettlementDays: null,
  installmentPlan: null,
  installments: null,
  method: "pix",
  paymentProfileId: null,
  paymentProfileName: null,
  paymentProfileRuleId: null,
  paymentProfileVersion: null,
  position: 0,
  processingFee: {
    amount: null,
    fixedAmount: null,
    mode: "unknown",
    percentage: null,
  },
} as const;

const detail = (): SaleDetailReadModel => ({
  cancellation: null,
  customer: { customerId: null, version: 0 },
  returnSummary: [
    {
      availableToReturn: 2,
      position: 0,
      restockedQuantity: 0,
      returnedQuantity: 0,
      sold: 2,
    },
  ],
  returns: [],
  sale: {
    adjustments: [],
    items: [
      {
        chargedUnitPrice: "50.00",
        listedUnitPrice: "50.00",
        position: 0,
        productId: "00000000-0000-4000-8000-000000000050",
        productLabel: ITEM_LABEL,
        quantity: 2,
        unitCost: null,
        variantId: "00000000-0000-4000-8000-000000000051",
      },
    ],
    payment: PIX,
    payments: [PIX],
    sale: {
      commandId: "00000000-0000-4000-8000-000000000060",
      confirmedAt: "2026-06-10T12:00:01.000Z",
      currency: "BRL",
      id: SALE_ID,
      occurredAt: "2026-06-10T12:00:00.000Z",
      occurredOn: "2026-06-10",
      recordedAt: null,
    },
    totals: {
      discountTotal: "0.00",
      freightTotal: "0.00",
      paymentSurchargeTotal: "0.00",
      subtotal: "100.00",
      surchargeTotal: "0.00",
      totalDue: "100.00",
    },
  },
});

function renderPage() {
  window.history.replaceState(null, "", `/sales/detail?saleId=${SALE_ID}`);
  return render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <SaleDetailPage />
    </StaticOrganizationProvider>
  );
}

async function confirmCancel() {
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", ACTIONS_MENU));
  await user.click(await screen.findByRole("menuitem", CANCEL_SALE));
  await user.click(
    await screen.findByRole("button", { name: "Revisar cancelamento" })
  );
  await user.click(
    await screen.findByRole("button", { name: "Confirmar cancelamento" })
  );
  await waitFor(() => expect(cancelSale).toHaveBeenCalled());
}

async function confirmReturn() {
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", ACTIONS_MENU));
  await user.click(await screen.findByRole("menuitem", REGISTER_RETURN));
  fireEvent.change(await screen.findByRole("textbox", RETURNED_FIELD), {
    target: { value: "1" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Revisar devolução" }));
  fireEvent.click(
    await screen.findByRole("button", { name: "Confirmar devolução" })
  );
  await waitFor(() => expect(returnSale).toHaveBeenCalled());
}

const pageText = () => document.body.textContent ?? "";

beforeEach(() => {
  getSale.mockReset();
  cancelSale.mockReset();
  returnSale.mockReset();
});

afterEach(cleanup);

describe("a recusa de cancelar ou devolver cuja releitura da venda falhou", () => {
  it(
    "cancelar: não diz que recarregou, diz a frase curta e o erro de carga segue",
    async () => {
      getSale
        .mockResolvedValueOnce(detail())
        .mockRejectedValue(new Error(READ_FAILED));
      cancelSale.mockRejectedValue(
        refusal("CONFLICT", "sale_already_cancelled")
      );
      renderPage();
      await confirmCancel();

      await screen.findByText(LOAD_ERROR, { exact: false });
      await waitFor(() =>
        expect(pageText()).toContain(ALREADY_CANCELLED_SHORT)
      );
      expect(pageText()).not.toContain(RELOADED);
      expect(pageText()).toContain(LOAD_ERROR);
    },
    LONG_JOURNEY
  );

  it(
    "devolver: não diz que recarregou, diz a frase curta e o erro de carga segue",
    async () => {
      getSale
        .mockResolvedValueOnce(detail())
        .mockRejectedValue(new Error(READ_FAILED));
      returnSale.mockRejectedValue(
        refusal("CONFLICT", "sale_return_exceeds_available")
      );
      renderPage();
      await confirmReturn();

      await screen.findByText(LOAD_ERROR, { exact: false });
      await waitFor(() => expect(pageText()).toContain(EXCEEDS_SHORT));
      expect(pageText()).not.toContain(RELOADED);
      expect(pageText()).toContain(LOAD_ERROR);
    },
    LONG_JOURNEY
  );

  it(
    "cancelar: com a releitura bem-sucedida, a frase completa de hoje",
    async () => {
      getSale.mockResolvedValue(detail());
      cancelSale.mockRejectedValue(
        refusal("CONFLICT", "sale_already_cancelled")
      );
      renderPage();
      await confirmCancel();

      await waitFor(() => expect(getSale).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(pageText()).toContain(ALREADY_CANCELLED_FULL));
      expect(pageText()).not.toContain(LOAD_ERROR);
    },
    LONG_JOURNEY
  );

  it(
    "devolver: com a releitura bem-sucedida, a frase completa de hoje",
    async () => {
      getSale.mockResolvedValue(detail());
      returnSale.mockRejectedValue(
        refusal("CONFLICT", "sale_return_exceeds_available")
      );
      renderPage();
      await confirmReturn();

      await waitFor(() => expect(getSale).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(pageText()).toContain(EXCEEDS_FULL));
      expect(pageText()).not.toContain(LOAD_ERROR);
    },
    LONG_JOURNEY
  );

  it(
    "outro aviso que entrou no lugar não é trocado pela falha que chega depois",
    async () => {
      let failFirstRead: (error: Error) => void = () => undefined;
      getSale
        .mockResolvedValueOnce(detail())
        .mockReturnValueOnce(
          new Promise((_resolve, reject) => {
            failFirstRead = reject;
          })
        )
        .mockRejectedValue(new Error(READ_FAILED));
      cancelSale
        .mockRejectedValueOnce(refusal("CONFLICT", "sale_already_cancelled"))
        .mockRejectedValueOnce(refusal("CONFLICT", "sale_has_returns"));
      renderPage();
      await confirmCancel();
      await waitFor(() => expect(pageText()).toContain(ALREADY_CANCELLED_FULL));

      const user = userEvent.setup();
      await user.click(
        await screen.findByRole("button", { name: "Revisar cancelamento" })
      );
      await user.click(
        await screen.findByRole("button", { name: "Confirmar cancelamento" })
      );
      await waitFor(() => expect(cancelSale).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(pageText()).toContain(HAS_RETURNS_SHORT));

      failFirstRead(new Error(READ_FAILED));
      await waitFor(() => expect(getSale).toHaveBeenCalledTimes(3));
      expect(pageText()).toContain(HAS_RETURNS_SHORT);
      expect(pageText()).not.toContain(ALREADY_CANCELLED_SHORT);
      expect(pageText()).not.toContain(RELOADED);
    },
    LONG_JOURNEY
  );

  it.each([
    [
      "cancelar: já tem devoluções",
      "cancel",
      "sale_has_returns",
      HAS_RETURNS_SHORT,
      HAS_RETURNS_FULL,
    ],
    [
      "cancelar: motivo desconhecido",
      "cancel",
      "outro_motivo",
      STATE_CHANGED_SHORT,
      STATE_CHANGED_FULL,
    ],
    [
      "devolver: venda cancelada",
      "return",
      "sale_not_returnable",
      NOT_RETURNABLE_SHORT,
      NOT_RETURNABLE_FULL,
    ],
  ] as const)(
    "%s: com a releitura rejeitada, a página diz a frase curta e o erro de carga segue",
    async (_label, action, reason, short, full) => {
      getSale
        .mockResolvedValueOnce(detail())
        .mockRejectedValue(new Error(READ_FAILED));
      if (action === "cancel") {
        cancelSale.mockRejectedValue(refusal("CONFLICT", reason));
      } else {
        returnSale.mockRejectedValue(refusal("CONFLICT", reason));
      }
      renderPage();
      await (action === "cancel" ? confirmCancel() : confirmReturn());

      await screen.findByText(LOAD_ERROR, { exact: false });
      await waitFor(() => expect(pageText()).toContain(short));
      expect(pageText()).not.toContain(full);
      expect(pageText()).not.toContain(RELOADED);
      expect(pageText()).toContain(LOAD_ERROR);
    },
    LONG_JOURNEY
  );

  it(
    "a releitura ultrapassada que falha não derruba a mais nova que leu: o aviso segue completo",
    async () => {
      let failFirstRead: (error: Error) => void = () => undefined;
      getSale
        .mockResolvedValueOnce(detail())
        .mockReturnValueOnce(
          new Promise((_resolve, reject) => {
            failFirstRead = reject;
          })
        )
        .mockResolvedValue(detail());
      cancelSale
        .mockRejectedValueOnce(refusal("CONFLICT", "sale_already_cancelled"))
        .mockRejectedValueOnce(refusal("CONFLICT", "sale_has_returns"));
      renderPage();
      await confirmCancel();
      await waitFor(() => expect(pageText()).toContain(ALREADY_CANCELLED_FULL));

      const user = userEvent.setup();
      await user.click(
        await screen.findByRole("button", { name: "Revisar cancelamento" })
      );
      await user.click(
        await screen.findByRole("button", { name: "Confirmar cancelamento" })
      );
      await waitFor(() => expect(getSale).toHaveBeenCalledTimes(3));
      await waitFor(() => expect(pageText()).toContain(HAS_RETURNS_FULL));

      failFirstRead(new Error(READ_FAILED));
      await waitFor(() => expect(pageText()).toContain(HAS_RETURNS_FULL));
      expect(pageText()).not.toContain(ALREADY_CANCELLED_FULL);
      expect(pageText()).not.toContain(LOAD_ERROR);
    },
    LONG_JOURNEY
  );
});

type Mapper = (error: unknown) => OperationFailure;

const PHRASES: ReadonlyArray<
  readonly [
    string,
    Mapper,
    (failure: OperationFailure) => string | null,
    unknown,
    string,
    string,
  ]
> = [
  [
    "cancelar: já cancelada",
    mapCancelError,
    cancelUnreadMessage,
    refusal("CONFLICT", "sale_already_cancelled"),
    ALREADY_CANCELLED_FULL,
    ALREADY_CANCELLED_SHORT,
  ],
  [
    "cancelar: já tem devoluções",
    mapCancelError,
    cancelUnreadMessage,
    refusal("CONFLICT", "sale_has_returns"),
    HAS_RETURNS_FULL,
    HAS_RETURNS_SHORT,
  ],
  [
    "cancelar: conflito sem motivo conhecido",
    mapCancelError,
    cancelUnreadMessage,
    refusal("CONFLICT", "outro_motivo"),
    STATE_CHANGED_FULL,
    STATE_CHANGED_SHORT,
  ],
  [
    "devolver: acima do disponível",
    mapReturnError,
    returnUnreadMessage,
    refusal("CONFLICT", "sale_return_exceeds_available"),
    EXCEEDS_FULL,
    EXCEEDS_SHORT,
  ],
  [
    "devolver: venda cancelada",
    mapReturnError,
    returnUnreadMessage,
    refusal("CONFLICT", "sale_not_returnable"),
    NOT_RETURNABLE_FULL,
    NOT_RETURNABLE_SHORT,
  ],
];

describe("as cinco frases curtas", () => {
  it.each(PHRASES)(
    "%s: o mapa segue com a frase completa e as mesmas chaves; a curta sai dela",
    (_label, map, unread, error, full, short) => {
      const failure = map(error);
      expect(Object.keys(failure).sort()).toEqual([
        "discardAttempt",
        "message",
        "reason",
        "reloadDetail",
        "unknownOutcome",
      ]);
      expect(failure.message).toBe(full);
      expect(failure.reloadDetail).toBe(true);
      expect(unread(failure)).toBe(short);
    }
  );

  it("não há frase curta onde a mensagem não diz que recarregou", () => {
    expect(
      cancelUnreadMessage(mapCancelError(refusal("FORBIDDEN")))
    ).toBeNull();
    expect(
      returnUnreadMessage(mapReturnError(refusal("BAD_REQUEST")))
    ).toBeNull();
    expect(
      cancelUnreadMessage(mapCancelError(new TypeError("network")))
    ).toBeNull();
  });
});

describe("a frase curta no lugar do aviso", () => {
  const announced = { message: ALREADY_CANCELLED_FULL, ok: false };

  it("troca o aviso que foi anunciado", () => {
    expect(
      noticeAfterUnreadRead(announced, announced, ALREADY_CANCELLED_SHORT)
    ).toEqual({ message: ALREADY_CANCELLED_SHORT, ok: false });
  });

  it("não troca outro aviso que entrou no lugar, nem a página sem aviso", () => {
    const other = { message: "Cliente vinculado.", ok: true };
    expect(
      noticeAfterUnreadRead(other, announced, ALREADY_CANCELLED_SHORT)
    ).toBe(other);
    expect(
      noticeAfterUnreadRead(null, announced, ALREADY_CANCELLED_SHORT)
    ).toBeNull();
  });
});
