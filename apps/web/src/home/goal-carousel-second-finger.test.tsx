// @vitest-environment happy-dom
import type { GoalReadModel } from "@polaris/contracts";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { GoalSlides, useGoalPosition } from "./goal-carousel";

const goalNamed = (n: number, name: string): GoalReadModel => ({
  achievedValue: null,
  createdAt: "2026-11-01T12:00:00.000Z",
  endsOn: "2026-11-30",
  id: `0199c2d0-0000-7000-8000-00000000070${n}`,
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

const GOALS = [
  goalNamed(1, "Alfa"),
  goalNamed(2, "Beta"),
  goalNamed(3, "Gama"),
];

function Carousel() {
  const position = useGoalPosition(GOALS);
  return (
    <GoalSlides
      position={position}
      slides={GOALS.map((goal) => ({
        id: goal.id,
        node: <p>{goal.name}</p>,
      }))}
    />
  );
}

function open(): string {
  return document.querySelector('[data-goal-slide="open"]')?.textContent ?? "";
}

/** The two fingers on the screen: the browser gives each its own id, and only the first one is primary. */
const FIRST = { isPrimary: true, pointerId: 1 };
const SECOND = { isPrimary: false, pointerId: 2 };

function touch(
  type: "pointercancel" | "pointerdown" | "pointerup",
  finger: typeof FIRST,
  x: number
) {
  const area = document.querySelector("[data-goal-slides]");
  if (!area) {
    throw new Error("sem a área das metas");
  }
  act(() => {
    area.dispatchEvent(
      new PointerEvent(type, {
        ...finger,
        bubbles: true,
        clientX: x,
        clientY: 100,
        pointerType: "touch",
      })
    );
  });
}

afterEach(cleanup);

describe("Meta em carrossel: o segundo dedo", () => {
  it("levantar longe de onde o primeiro está parado não troca a meta, e o arrasto do primeiro ainda troca uma vez", () => {
    render(<Carousel />);
    touch("pointerdown", FIRST, 100);
    touch("pointerdown", SECOND, 200);

    touch("pointerup", SECOND, 20);
    expect(open()).toBe("Alfa");

    touch("pointerup", FIRST, 0);
    expect(open()).toBe("Beta");
  });

  it("ser cancelado não encerra o gesto do primeiro", () => {
    render(<Carousel />);
    touch("pointerdown", FIRST, 100);
    touch("pointerdown", SECOND, 200);
    touch("pointercancel", SECOND, 200);

    touch("pointerup", FIRST, 0);

    expect(open()).toBe("Beta");
  });
});
