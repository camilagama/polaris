// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import {
  type ChangeEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Sidebar, SidebarProvider, useSidebar } from "@/ui/sidebar";
import { PHONE_QUERY } from "../lib/breakpoints";
import { keepForReturn, takeKept } from "../lib/kept-for-return";
import { replaceAddress, useAddress } from "./address";
import { PlanCard } from "./menu-progress";

const PRO = { name: "Conhecer o Pro" };
const FOLDED = { name: "Plano Free, 12 de 50 variantes, conhecer o Pro" };
const DRAFT = "plan-card-open";
const view = { usage: { max: 50, used: 12 } };

/** A screen that keeps what was typed when the app takes the person elsewhere, as the forms of the app do. */
function Products() {
  const [text, setText] = useState(() => takeKept<string>(DRAFT) ?? "");
  const latest = useRef(text);
  latest.current = text;
  useEffect(() => () => keepForReturn(DRAFT, latest.current), []);
  const type = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => setText(event.target.value),
    []
  );
  return <input aria-label="Nome do produto" onChange={type} value={text} />;
}

function Page() {
  const { pathname } = useAddress();
  return pathname === "/configuracoes" ? <h1>Assinatura</h1> : <Products />;
}

function More() {
  const { setOpenMobile } = useSidebar();
  const open = useCallback(() => setOpenMobile(true), [setOpenMobile]);
  return (
    <button onClick={open} type="button">
      Mais
    </button>
  );
}

function draw() {
  render(
    <SidebarProvider>
      <More />
      <Sidebar mobileTitle="Mais" side="right">
        <PlanCard view={view} />
      </Sidebar>
      <Page />
    </SidebarProvider>
  );
}

/** A narrow window with a finger for a pointer: the panel closes with no exit animation. */
function onPhone() {
  vi.stubGlobal("innerWidth", 360);
  vi.stubGlobal("matchMedia", (query: string) => ({
    addEventListener: () => undefined,
    matches: query === PHONE_QUERY || query === "(pointer: coarse)",
    media: query,
    removeEventListener: () => undefined,
  }));
}

const field = () => screen.getByRole<HTMLInputElement>("textbox");
const address = () => `${window.location.pathname}${window.location.search}`;
const panel = () => document.querySelector("dialog") as HTMLDialogElement;

/** Clicks the link and lets the app do its part; false when the browser's own load of the page was called off. */
function follow(name: { name: string }): boolean {
  const loads = fireEvent.click(screen.getByRole("link", name));
  act(() => {
    vi.runAllTimers();
  });
  return loads;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
  takeKept(DRAFT);
  window.localStorage.clear();
  window.history.replaceState(null, "", "/produtos");
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("o caminho do cartão do plano até a Assinatura", () => {
  it.each([
    ["no cartão aberto", PRO, "true"],
    ["no ícone da barra dobrada", FOLDED, "false"],
  ])(
    "%s, abre sem recarregar e o que foi digitado está lá na volta",
    (_where, link, stored) => {
      window.localStorage.setItem("sidebar_state", stored);
      draw();
      fireEvent.change(field(), { target: { value: "Caneca azul" } });
      expect(follow(link)).toBe(false);
      expect(address()).toBe("/configuracoes?aba=assinatura");
      expect(screen.getByRole("heading", { name: "Assinatura" })).toBeTruthy();
      act(() => replaceAddress("/produtos"));
      expect(field().value).toBe("Caneca azul");
    }
  );

  it("na folha Mais do celular, a folha fecha antes de abrir a Assinatura", () => {
    onPhone();
    draw();
    fireEvent.click(screen.getByRole("button", { name: "Mais" }));
    expect(panel().open).toBe(true);
    const openWhenTheAddressChanged: boolean[] = [];
    const record = () => openWhenTheAddressChanged.push(panel().open);
    window.addEventListener("polaris:address", record);
    follow(PRO);
    window.removeEventListener("polaris:address", record);
    expect(openWhenTheAddressChanged).toEqual([false]);
    expect(address()).toBe("/configuracoes?aba=assinatura");
  });

  it("na folha Mais do celular o cartão é o compacto, sem a faixa de desenho", () => {
    onPhone();
    draw();
    fireEvent.click(screen.getByRole("button", { name: "Mais" }));
    expect(screen.getByRole("link", PRO)).toBeTruthy();
    expect(document.querySelector("[data-plan-card-art]")).toBeNull();
  });
});
