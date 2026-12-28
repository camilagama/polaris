import { NOT_FIXED_BY_READING, PROBLEM_TEXT, type Problem } from "../api";
import { environmentText, type ScreenTools } from "../app";
import { facts, tableRow } from "../blocks";
import { type Dom, labelName } from "../dom";
import {
  type EntryArtFocus,
  type PreparedFiles,
  type PrepareProblem,
  prepareEntryArt,
} from "../entry-art-prepare";
import { brasiliaDay } from "../format";
import { createNotice } from "../notice";
import { RECORD_LABEL } from "../record-label";
import { writeMayHaveHappened } from "../refusal";
import { isUuid } from "../uuid";
import { radioChoice } from "./privacy-form";

const NO_PICTURES =
  "Nenhuma imagem enviada. Escolha um arquivo em Enviar imagem.";
const FILE_HELP =
  "JPG, PNG ou WebP, até 10 MB, com pelo menos 1200 × 1500 px. Sem texto nem logotipo na imagem.";
const FRAMING_NOTE =
  "A tela corta as bordas conforme a largura. Deixe o que importa no centro.";
export const NOT_SENT = "A imagem não foi enviada. Tente novamente.";
export const SEND_UNKNOWN =
  "Não deu para confirmar o envio. Toque em Publicar imagem de novo: a imagem não entra duas vezes.";
export const LIST_CHANGED = "A lista mudou. Confira e tente de novo.";
export const NOT_PUBLISHED =
  "A tela de entrada ainda mostra a lista anterior. Toque em Reler as imagens.";
export const REMOVE_EFFECT = "Ela sai da tela de entrada em até 10 minutos.";
export const SEND_UNREAD =
  "Imagem enviada, mas a lista não foi relida. Toque em Reler as imagens.";
export const ORDER_UNREAD =
  "A ordem mudou, mas a lista não foi relida. Toque em Reler as imagens.";
export const REMOVE_UNREAD =
  "Imagem removida, mas a lista não foi relida. Toque em Reler as imagens.";
const ORDER_UNKNOWN =
  "Não deu para confirmar a nova ordem. Confira a lista antes de tentar de novo.";
const REMOVE_UNKNOWN =
  "Não deu para confirmar a remoção. Confira a lista antes de tentar de novo.";

const PREPARE_TEXT: Readonly<Record<PrepareProblem, string>> = {
  failed: NOT_SENT,
  format: "Formato não aceito. Envie JPG, PNG ou WebP.",
  too_big: "Arquivo grande demais. Envie até 10 MB.",
  too_small: "Imagem pequena demais. Envie com pelo menos 1200 × 1500 px.",
};

const limitReached = (limit: number) =>
  `Limite de ${limit} imagens. Remova uma para enviar outra.`;

/** The limit of the product until the server, which decides it, says its own. */
const LIMIT = 3;
const FRAMINGS: readonly (readonly [EntryArtFocus, string])[] = [
  ["center", "Centro"],
  ["top", "Alto"],
  ["bottom", "Baixo"],
  ["left", "Esquerda"],
  ["right", "Direita"],
];
const HEADERS = ["Miniatura", "Imagem", "Ações"] as const;

interface Picture {
  createdAt: string;
  id: string;
}

interface PictureList {
  images: Picture[];
  limit: number;
  published: boolean;
  version: number;
}

/** A change the server took; `error` is a refusal it named, read from the statuses that carry one. */
interface Changed {
  error?: unknown;
  published?: unknown;
  version?: unknown;
}

/** One change of the set at a time, of either card. */
interface Writes {
  busy: boolean;
}

/** The buttons of one row, by their names. */
type RowControls = Map<string, HTMLButtonElement>;

interface ListCard {
  element: HTMLElement;
  has: (id: string) => boolean;
  /** Takes or frees the one change at a time, turning the buttons of the rows off with it. */
  lock: (on: boolean) => void;
  /** Whether the entry screen already shows what the last read holds. */
  published: () => boolean;
  /** Reads the list again; false when it could not be read. */
  reload: () => Promise<boolean>;
}

interface SendCard {
  element: HTMLElement;
  /** What the last read says of the set. */
  show: (count: number, limit: number) => void;
}

function isPictureList(value: unknown): value is PictureList {
  const list = value as Partial<PictureList> | null | undefined;
  return (
    Array.isArray(list?.images) &&
    typeof list.version === "number" &&
    typeof list.limit === "number" &&
    list.images.every(
      (image) => isUuid(image?.id) && typeof image.createdAt === "string"
    )
  );
}

const imagePath = (id: string) =>
  `/api/entry-art/${encodeURIComponent(id)}/image`;

/** The sentence for a change that ended in one of the page's problems without a doubt of what happened. */
function refusedText(problem: Problem): string {
  return problem === "conflict" || problem === "not_found"
    ? LIST_CHANGED
    : PROBLEM_TEXT[problem === "invalid" ? "failed" : problem];
}

function setDisabled(element: Element, disabled: boolean) {
  element.setAttribute("aria-disabled", disabled ? "true" : "false");
}

function setHidden(element: Element, hidden: boolean) {
  if (hidden) {
    element.setAttribute("hidden", "");
  } else {
    element.removeAttribute("hidden");
  }
}

function button(
  dom: Dom,
  text: string,
  attributes: Readonly<Record<string, string>>,
  onClick: () => void
): HTMLButtonElement {
  const element = dom.el(
    "button",
    { type: "button", ...attributes },
    text
  ) as HTMLButtonElement;
  element.addEventListener("click", onClick);
  return element;
}

/** The pictures in their order, with the buttons that move one and the review that removes one. */
function listCard(
  tools: ScreenTools,
  writes: Writes,
  changed: (count: number, limit: number) => void
): ListCard {
  const { api, dom } = tools;
  const notice = createNotice(dom);
  const title = dom.el("h2", { id: "imagens-titulo" }, "Imagens");
  const empty = dom.el("p", { class: "hint", hidden: "" }, NO_PICTURES);
  const behind = dom.el("p", { class: "warning", hidden: "" }, NOT_PUBLISHED);
  const rows = dom.el("tbody");
  const list = dom.el(
    "table",
    { class: "grid", hidden: "" },
    dom.el("caption", { class: "sr-only" }, "Imagens, na ordem da tela"),
    dom.el(
      "thead",
      {},
      dom.el(
        "tr",
        {},
        ...HEADERS.map((header) => dom.el("th", { scope: "col" }, header))
      )
    ),
    rows
  );
  const review = dom.el("div");
  const thumbnails = new Map<string, string>();
  let pictures: Picture[] = [];
  let version = 0;
  let published = true;
  let reading = 0;
  // moves and removal reviews asked so far: each one takes the notice of the list
  let asked = 0;
  let latest = Promise.resolve(true);
  let controls = new Map<string, RowControls>();

  const reread = button(
    dom,
    "Reler as imagens",
    { "aria-disabled": "false", class: "secondary", hidden: "" },
    async () => {
      if (writes.busy || reread.getAttribute("aria-disabled") === "true") {
        return;
      }
      review.replaceChildren();
      notice.status("Lendo as imagens…");
      setDisabled(reread, true);
      const pending = reload();
      const mine = reading;
      const before = asked;
      const read = await pending;
      setDisabled(reread, false);
      // whatever was done meanwhile says its own outcome
      if (read && mine === reading && before === asked) {
        notice.success("Imagens lidas.");
      }
    }
  );

  const busy = (on: boolean) => {
    writes.busy = on;
    for (const row of controls.values()) {
      for (const control of row.values()) {
        setDisabled(control, on);
      }
    }
  };

  const thumbnailsOf = async (images: readonly Picture[]) => {
    const kept = new Set(images.map((image) => image.id));
    for (const [id, url] of thumbnails) {
      if (!kept.has(id)) {
        dom.revokeObjectUrl(url);
        thumbnails.delete(id);
      }
    }
    await Promise.all(
      images
        .filter((image) => !thumbnails.has(image.id))
        .map(async ({ id }) => {
          const answer = await api.getImage(imagePath(id));
          if (answer.ok && !thumbnails.has(id)) {
            thumbnails.set(id, dom.objectUrl(answer.data));
          }
        })
    );
  };

  const thumbnailOf = (id: string) => {
    const src = thumbnails.get(id);
    return src === undefined
      ? dom.el("span", { class: "hint" }, "Prévia indisponível")
      : dom.el("img", { alt: "", height: "80", src, width: "64" });
  };

  const rowOf = (picture: Picture, index: number) => {
    const position = index + 1;
    const own: RowControls = new Map();
    const action = (name: string, onClick: () => void) => {
      const made = button(
        dom,
        name,
        {
          "aria-disabled": "false",
          "aria-label": `${name} imagem ${position}`,
          class: "secondary",
        },
        () => {
          if (!writes.busy) {
            onClick();
          }
        }
      );
      own.set(name, made);
      return made;
    };
    const actions = [
      index > 0 && action("Subir", () => move(picture.id, -1)),
      index < pictures.length - 1 &&
        action("Descer", () => move(picture.id, 1)),
      action("Remover", () => askRemoval(picture.id, position)),
    ];
    controls.set(picture.id, own);
    return tableRow(dom, HEADERS, [
      thumbnailOf(picture.id),
      dom.el(
        "div",
        {},
        dom.el("p", {}, `Imagem ${position}`),
        dom.el(
          "p",
          { class: "hint" },
          `Enviada em ${brasiliaDay(picture.createdAt)}`
        )
      ),
      dom.el("div", { class: "button-row" }, ...actions),
    ]);
  };

  const render = (limit: number) => {
    title.textContent = `Imagens (${pictures.length} de ${limit})`;
    controls = new Map();
    dom.fill(rows, ...pictures.map(rowOf));
    setHidden(list, pictures.length === 0);
    setHidden(empty, pictures.length > 0);
    setHidden(behind, published);
    setHidden(
      reread,
      published && pictures.every((picture) => thumbnails.has(picture.id))
    );
    changed(pictures.length, limit);
  };

  const failed = (problem: Problem) => {
    setHidden(reread, NOT_FIXED_BY_READING.has(problem));
    notice.alert(PROBLEM_TEXT[problem === "invalid" ? "failed" : problem]);
    return false;
  };

  // a read that a newer one overtook changes nothing and answers as the newer one does
  const readList = async (mine: number): Promise<boolean> => {
    const answer = await api.get<PictureList>("/api/entry-art");
    if (mine !== reading) {
      return latest;
    }
    if (!answer.ok) {
      return failed(answer.problem);
    }
    if (!isPictureList(answer.data)) {
      return failed("failed");
    }
    await thumbnailsOf(answer.data.images);
    if (mine !== reading) {
      return latest;
    }
    pictures = answer.data.images;
    ({ version } = answer.data);
    published = answer.data.published === true;
    render(answer.data.limit);
    return true;
  };

  const reload = (): Promise<boolean> => {
    reading += 1;
    latest = readList(reading);
    return latest;
  };

  const moved = (id: string, step: number) => {
    const own = controls.get(id);
    const [same, other] = step < 0 ? ["Subir", "Descer"] : ["Descer", "Subir"];
    (own?.get(same) ?? own?.get(other))?.focus();
    const position = pictures.findIndex((picture) => picture.id === id) + 1;
    notice.status(`Imagem movida para a posição ${position}.`);
  };

  const move = async (id: string, step: -1 | 1) => {
    const from = pictures.findIndex((picture) => picture.id === id);
    const ids = pictures.map((picture) => picture.id);
    ids.splice(from, 1);
    ids.splice(from + step, 0, id);
    asked += 1;
    review.replaceChildren();
    busy(true);
    notice.status("Mudando a ordem…");
    const answer = await api.post<Changed>(
      "/api/entry-art/order",
      { expectedVersion: version, ids },
      [409]
    );
    const read = await reload();
    busy(false);
    if (!answer.ok) {
      notice.alert(
        writeMayHaveHappened(answer)
          ? ORDER_UNKNOWN
          : refusedText(answer.problem)
      );
      return;
    }
    if (typeof answer.data.version !== "number") {
      notice.alert(LIST_CHANGED);
      return;
    }
    if (!read) {
      notice.alert(ORDER_UNREAD);
      return;
    }
    moved(id, step);
  };

  const removed = () => {
    notice.success(
      published ? `Imagem removida. ${REMOVE_EFFECT}` : "Imagem removida."
    );
  };

  const remove = async (id: string, controlsOfReview: HTMLElement[]) => {
    busy(true);
    for (const control of controlsOfReview) {
      setDisabled(control, true);
    }
    notice.status("Removendo…");
    const answer = await api.delete<Changed>(
      `/api/entry-art/${encodeURIComponent(id)}?expectedVersion=${version}`
    );
    const read = await reload();
    busy(false);
    review.replaceChildren();
    if (answer.ok) {
      if (read) {
        removed();
      } else {
        notice.alert(REMOVE_UNREAD);
      }
      return;
    }
    if (!writeMayHaveHappened(answer)) {
      notice.alert(refusedText(answer.problem));
      return;
    }
    if (read && !controls.has(id)) {
      removed();
      return;
    }
    notice.alert(REMOVE_UNKNOWN);
  };

  function askRemoval(id: string, position: number) {
    asked += 1;
    const heading = dom.el(
      "h3",
      { id: "imagem-remocao", tabindex: "-1" },
      `Remover a imagem ${position}?`
    );
    const confirm = button(
      dom,
      "Remover imagem",
      { class: "destructive" },
      () => {
        if (!writes.busy) {
          remove(id, [confirm, back]);
        }
      }
    );
    const back = button(dom, "Voltar", { class: "secondary" }, () => {
      if (!writes.busy) {
        review.replaceChildren();
        controls.get(id)?.get("Remover")?.focus();
      }
    });
    notice.clear();
    dom.fill(
      review,
      heading,
      dom.el("p", {}, REMOVE_EFFECT),
      facts(dom, [
        ["Ambiente", environmentText(tools.context)],
        ["Dá para desfazer", "Não. Para voltar, envie a imagem de novo."],
        [RECORD_LABEL, "A remoção fica na auditoria, com o seu e-mail."],
      ]),
      dom.el("div", { class: "button-row" }, confirm, back)
    );
    heading.focus();
  }

  const element = dom.el(
    "section",
    { "aria-labelledby": "imagens-titulo", class: "area" },
    title,
    notice.element,
    reread,
    behind,
    empty,
    dom.el("div", { class: "results" }, list),
    review
  );
  return {
    element,
    has: (id) => pictures.some((picture) => picture.id === id),
    lock: busy,
    published: () => published,
    reload: () => {
      if (pictures.length === 0 && title.textContent === "Imagens") {
        notice.status("Lendo as imagens…");
      }
      return reload().then((read) => {
        if (read) {
          notice.clear();
        }
        return read;
      });
    },
  };
}

/** A picture prepared to be sent: its ID is kept while it may have arrived, so sending it again adds nothing. */
interface Draft {
  files: PreparedFiles;
  focus: EntryArtFocus;
  id: string;
}

/** The file chosen, its 4:5 preview with the framing, the review and the send. */
function sendCard(
  tools: ScreenTools,
  writes: Writes,
  list: ListCard
): SendCard {
  const { api, dom } = tools;
  const notice = createNotice(dom);
  const framing = radioChoice(dom, "enquadre", "Enquadrar", FRAMINGS);
  framing.choose("center");
  const picture = dom.el("div");
  const review = dom.el("div");
  const fileName = dom.el("span", { class: "hint" });
  const full = dom.el("p", {
    class: "warning",
    hidden: "",
    id: "imagens-limite",
  });
  const input = dom.el("input", {
    accept: "image/jpeg,image/png,image/webp",
    "aria-hidden": "true",
    class: "sr-only",
    tabindex: "-1",
    type: "file",
  }) as HTMLInputElement;
  let file: File | null = null;
  let draft: Draft | null = null;
  let preview: string | null = null;
  let turn = 0;
  let limit = LIMIT;
  let closed = false;

  const choose = button(
    dom,
    "Escolher arquivo",
    {
      "aria-describedby": "imagens-ajuda",
      "aria-disabled": "false",
      class: "secondary",
    },
    () => {
      if (!(closed || writes.busy)) {
        input.click();
      }
    }
  );
  const reviewButton = button(
    dom,
    "Revisar",
    { "aria-disabled": "false" },
    () => {
      if (draft !== null && !writes.busy) {
        askSend(draft);
      }
    }
  );
  const options = dom.el(
    "div",
    { class: "controls" },
    framing.element,
    dom.el("p", { class: "hint" }, FRAMING_NOTE),
    dom.el("div", { class: "button-row" }, reviewButton)
  );
  const chosen = dom.el("div", { hidden: "" }, picture, options, review);

  const dropPreview = () => {
    if (preview !== null) {
      dom.revokeObjectUrl(preview);
      preview = null;
    }
    picture.replaceChildren();
  };

  const reset = () => {
    turn += 1;
    file = null;
    draft = null;
    fileName.textContent = "";
    dropPreview();
    review.replaceChildren();
    options.removeAttribute("hidden");
    chosen.setAttribute("hidden", "");
    framing.choose("center");
  };

  const showPreview = (files: PreparedFiles) => {
    dropPreview();
    preview = dom.objectUrl(files.large);
    dom.fill(
      picture,
      dom.el("img", {
        alt: "Prévia no recorte escolhido",
        height: "300",
        src: preview,
        width: "240",
      })
    );
    chosen.removeAttribute("hidden");
  };

  const prepare = async (source: File) => {
    turn += 1;
    const mine = turn;
    const focus = (framing.chosen() ?? "center") as EntryArtFocus;
    draft = null;
    review.replaceChildren();
    options.removeAttribute("hidden");
    setDisabled(reviewButton, true);
    notice.status("Preparando a imagem…");
    const prepared = await prepareEntryArt(dom.document, source, focus);
    if (mine !== turn) {
      return;
    }
    if (!prepared.ok) {
      reset();
      notice.alert(PREPARE_TEXT[prepared.problem]);
      return;
    }
    draft = { files: prepared.files, focus, id: crypto.randomUUID() };
    showPreview(prepared.files);
    setDisabled(reviewButton, false);
    notice.status("Prévia pronta. Confira o enquadre e toque em Revisar.");
  };

  input.addEventListener("change", () => {
    const picked = input.files?.[0];
    // emptied so that choosing the same file again is a change too
    input.value = "";
    if (picked === undefined || closed || writes.busy) {
      return;
    }
    reset();
    file = picked;
    fileName.textContent = labelName(picked.name);
    prepare(picked);
  });
  // preparing again only draws here, so it does not wait for a change of the list in flight
  framing.element.addEventListener("change", () => {
    if (file !== null) {
      prepare(file);
    }
  });

  /** What the page says of a picture the server took, by the read made after it. */
  const taken = (read: boolean) => {
    reset();
    if (!read) {
      notice.alert(SEND_UNREAD);
      return;
    }
    notice.success(list.published() ? "Imagem publicada." : "Imagem enviada.");
  };

  const send = async (
    sent: Draft,
    confirm: HTMLButtonElement,
    back: HTMLElement
  ) => {
    list.lock(true);
    setDisabled(choose, true);
    confirm.textContent = "Publicando…";
    setDisabled(confirm, true);
    setDisabled(back, true);
    notice.status("Publicando…");
    await deliver(sent);
    list.lock(false);
    setDisabled(choose, closed);
    confirm.textContent = "Publicar imagem";
    setDisabled(confirm, false);
    setDisabled(back, false);
  };

  const deliver = async (sent: Draft) => {
    const form = new FormData();
    form.append("focus", sent.focus);
    form.append("large", sent.files.large, "large.jpg");
    form.append("small", sent.files.small, "small.jpg");
    const answer = await api.postForm<Changed>(
      "/api/entry-art",
      form,
      { "x-entry-art-id": sent.id },
      [409, 413, 422]
    );
    if (answer.ok && typeof answer.data.version === "number") {
      taken(await list.reload());
      return;
    }
    if (answer.ok) {
      await refused(sent, answer.data.error);
      return;
    }
    if (!writeMayHaveHappened(answer)) {
      notice.alert(
        answer.problem === "invalid" ? NOT_SENT : PROBLEM_TEXT[answer.problem]
      );
      return;
    }
    if ((await list.reload()) && list.has(sent.id)) {
      taken(true);
      return;
    }
    // a set that filled up meanwhile dropped the review: there is nothing left to send again
    notice.alert(closed ? limitReached(limit) : SEND_UNKNOWN);
  };

  const refused = async (sent: Draft, error: unknown) => {
    if (error === "entry_art_limit") {
      reset();
      await list.reload();
      notice.alert(limitReached(limit));
      return;
    }
    // the ID is taken by other files: the next send of these is a new picture
    if (error === "entry_art_conflict") {
      sent.id = crypto.randomUUID();
    }
    notice.alert(NOT_SENT);
  };

  function askSend(sent: Draft) {
    const heading = dom.el(
      "h3",
      { id: "imagem-revisao", tabindex: "-1" },
      "Revise antes de publicar"
    );
    const confirm = button(dom, "Publicar imagem", {}, () => {
      if (!writes.busy) {
        send(sent, confirm, back);
      }
    });
    const back = button(dom, "Voltar", { class: "secondary" }, () => {
      if (!writes.busy) {
        review.replaceChildren();
        options.removeAttribute("hidden");
        reviewButton.focus();
      }
    });
    notice.clear();
    options.setAttribute("hidden", "");
    dom.fill(
      review,
      heading,
      facts(dom, [
        ["Ambiente", environmentText(tools.context)],
        ["Enquadre", FRAMINGS.find(([code]) => code === sent.focus)?.[1] ?? ""],
        [
          "O que acontece",
          "A imagem passa a aparecer na tela de entrada, no computador.",
        ],
        ["Dá para desfazer", "Sim, removendo a imagem nesta tela."],
        [RECORD_LABEL, "A publicação fica na auditoria, com o seu e-mail."],
      ]),
      dom.el("div", { class: "button-row" }, confirm, back)
    );
    heading.focus();
  }

  const element = dom.el(
    "section",
    { "aria-labelledby": "envio-titulo", class: "area" },
    dom.el("h2", { id: "envio-titulo" }, "Enviar imagem"),
    full,
    dom.el("p", { class: "hint", id: "imagens-ajuda" }, FILE_HELP),
    dom.el("div", { class: "hint-row" }, choose, fileName),
    input,
    notice.element,
    chosen
  );
  return {
    element,
    show: (count, max) => {
      limit = max;
      closed = count >= max;
      full.textContent = closed ? limitReached(max) : "";
      setHidden(full, !closed);
      setDisabled(choose, closed);
      choose.setAttribute(
        "aria-describedby",
        closed ? "imagens-limite imagens-ajuda" : "imagens-ajuda"
      );
      if (closed && file !== null) {
        reset();
        notice.clear();
      }
    },
  };
}

/**
 * Imagens da tela de entrada (`/imagens-da-entrada`, ADR 0108): the pictures beside the entry form, at most three.
 * Each one is prepared in this browser and sent after a review; moving one up or down is immediate, removing one asks
 * first. Every change reads the list again, so the page shows what the server holds; the server decides the limit,
 * the order and who may change it.
 */
export function entryArtView(tools: ScreenTools): HTMLElement[] {
  const writes: Writes = { busy: false };
  let send: SendCard | null = null;
  const list = listCard(tools, writes, (count, limit) => {
    send?.show(count, limit);
  });
  send = sendCard(tools, writes, list);
  list.reload();
  return [list.element, send.element];
}
