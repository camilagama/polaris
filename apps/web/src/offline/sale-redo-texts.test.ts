import { describe, expect, it } from "vitest";
import {
  REDO_ALREADY_MESSAGE,
  REDO_BLOCKED_MESSAGE,
  REDO_BUSY_MESSAGE,
  REDO_DONE_NOTICE,
  REDO_FAILED_MESSAGE,
  REDO_OFFLINE_MESSAGE,
  REDO_OPENED_NOTICE,
  REDO_UNREADABLE_MESSAGE,
} from "./sale-redo";

describe("the words of redoing a refused sale", () => {
  it("items that cannot be sold as they were", () => {
    expect(REDO_BLOCKED_MESSAGE).toBe(
      "A venda não foi preenchida em Vender porque estes itens não podem ser vendidos como estavam. Resolva (receba o estoque, restaure o produto) e tente novamente, ou registre a venda à mão em Vender. Nada foi apagado."
    );
  });

  it("the stored sale could not be read", () => {
    expect(REDO_UNREADABLE_MESSAGE).toBe(
      "Não conseguimos ler os itens desta venda guardada. Nada foi apagado; registre a venda à mão em Vender antes de descartar esta."
    );
  });

  it("a sale is already in progress in Vender", () => {
    expect(REDO_BUSY_MESSAGE).toBe(
      "Há uma venda em andamento em Vender. Termine ou limpe essa venda e volte aqui: assim ela não é trocada sem você querer."
    );
  });

  it("the form was filled: what the person is doing", () => {
    expect(REDO_OPENED_NOTICE).toBe(
      "Você está refazendo uma venda recusada. Confira os itens e confirme: entra como uma venda nova, com a data e a hora de agora. Depois de confirmar, descarte a venda recusada em Pendências."
    );
  });

  it("the new sale was recorded", () => {
    expect(REDO_DONE_NOTICE).toBe(
      "Venda refeita. A venda recusada continua em Pendências: descarte-a lá, agora que a nova está registrada."
    );
  });

  it("the sale was already redone", () => {
    expect(REDO_ALREADY_MESSAGE).toBe(
      "Esta venda já foi refeita (em outra aba ou antes). Nada foi apagado. Feche e abra Pendências para ver o estado atual."
    );
  });

  it("the catalog and the balance could not be checked", () => {
    expect(REDO_OFFLINE_MESSAGE).toBe(
      "Não conseguimos conferir agora o catálogo e o saldo dos itens (sem conexão ou o Polaris não respondeu). Nada foi apagado. Tente novamente com conexão."
    );
  });

  it("Vender did not open", () => {
    expect(REDO_FAILED_MESSAGE).toBe(
      "Não foi possível abrir a venda em Vender. Nada foi apagado. Tente novamente."
    );
  });
});
