// @vitest-environment happy-dom
import type { GoalReadModel } from "@polaris/contracts";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { GoalSlides, GoalStepper, useGoalPosition } from "./goal-carousel";

const goalNamed = (n: number, name: string): GoalReadModel => ({
  achievedValue: null,
  createdAt: "2026-11-01T12:00:00.000Z",
  endsOn: "2026-11-30",
  id: `0199c2d0-0000-7000-8000-00000000060${n}`,
  kind: "net_sales",
  name,
  organizationId: "org",
  paused: false,
  progress: null,
  settledAt: null,
  startsOn: "2026-11-01",
  status: "active",
  target: "5000.00",
  updatedAt: "2026-11-01T12:00:00.000Z",
  version: 1,
});

const A = goalNamed(1, "Alfa");
const B = goalNamed(2, "Beta");
const C = goalNamed(3, "Gama");

function Carousel({ goals }: { goals: readonly GoalReadModel[] }) {
  const position = useGoalPosition(goals);
  return (
    <>
      <GoalStepper {...position} />
      <GoalSlides
        position={position}
        slides={goals.map((goal) => ({
          id: goal.id,
          node: <p>{goal.name}</p>,
        }))}
      />
    </>
  );
}

function open(): string {
  return document.querySelector('[data-goal-slide="open"]')?.textContent ?? "";
}

function pointer(
  type: "pointerdown" | "pointerup",
  { x, y = 100, primary = true, pointerType = "touch", id = 0 }: Pointer
) {
  const area = document.querySelector("[data-goal-slides]");
  if (!area) {
    throw new Error("sem a área das metas");
  }
  act(() => {
    area.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        clientX: x,
        clientY: y,
        isPrimary: primary,
        pointerId: id,
        pointerType,
      })
    );
  });
}

interface Pointer {
  id?: number;
  pointerType?: string;
  primary?: boolean;
  x: number;
  y?: number;
}

afterEach(() => {
  cleanup();
});

describe("Meta em carrossel: quem troca a meta", () => {
  it("a seta segue a ordem da lista relida, mesmo com a meta em vista no mesmo lugar", () => {
    const { rerender } = render(<Carousel goals={[A, B, C]} />);
    fireEvent.click(screen.getByRole("button", { name: "Próxima meta" }));
    rerender(<Carousel goals={[C, B, A]} />);
    expect(open()).toBe("Beta");

    fireEvent.click(screen.getByRole("button", { name: "Próxima meta" }));

    expect(open()).toBe("Alfa");
    expect(screen.getByRole("status").textContent).toBe("Meta 3 de 3: Alfa");
  });

  it("a troca é anunciada ao leitor de tela sem interromper", () => {
    render(<Carousel goals={[A, B, C]} />);

    fireEvent.click(screen.getByRole("button", { name: "Próxima meta" }));

    const status = screen.getByRole("status");
    expect(status.textContent).toBe("Meta 2 de 3: Beta");
    expect(status.getAttribute("aria-live")).toBe("polite");
  });

  it("o segundo dedo que encosta não muda de onde o gesto do primeiro é medido", () => {
    render(<Carousel goals={[A, B, C]} />);

    pointer("pointerdown", { x: 100 });
    pointer("pointerdown", { primary: false, x: 260 });
    pointer("pointerup", { x: 100 });
    expect(open()).toBe("Alfa");

    pointer("pointerdown", { x: 100 });
    pointer("pointerdown", { primary: false, x: 0 });
    pointer("pointerup", { x: 40 });
    expect(open()).toBe("Beta");
  });

  it("um arrasto troca uma vez só, mesmo com um segundo dedo saindo depois", () => {
    render(<Carousel goals={[A, B, C]} />);

    pointer("pointerdown", { x: 100 });
    pointer("pointerdown", { id: 2, primary: false, x: 200 });
    pointer("pointerup", { x: 0 });
    pointer("pointerup", { id: 2, primary: false, x: 0 });
    pointer("pointerup", { x: 0 });

    expect(open()).toBe("Beta");
  });

  it("arrastar com a caneta não troca a meta", () => {
    render(<Carousel goals={[A, B, C]} />);

    pointer("pointerdown", { pointerType: "pen", x: 200 });
    pointer("pointerup", { pointerType: "pen", x: 100 });

    expect(open()).toBe("Alfa");
  });

  it("uma diagonal para cima, mais alta que larga, é rolagem e não troca", () => {
    render(<Carousel goals={[A, B, C]} />);

    pointer("pointerdown", { x: 100, y: 300 });
    pointer("pointerup", { x: 40, y: 200 });

    expect(open()).toBe("Alfa");
  });
});
