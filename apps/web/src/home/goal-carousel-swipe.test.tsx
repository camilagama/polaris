// @vitest-environment happy-dom
import type { GoalReadModel } from "@polaris/contracts";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { GoalSlides, useGoalPosition } from "./goal-carousel";

const goalNamed = (n: number, name: string): GoalReadModel => ({
  achievedValue: null,
  createdAt: "2026-11-01T12:00:00.000Z",
  endsOn: "2026-11-30",
  id: `0199c2d0-0000-7000-8000-00000000050${n}`,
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

function Harness() {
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

const unmounts: (() => void)[] = [];

function mount() {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => {
    root.render(<Harness />);
  });
  unmounts.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  const area = host.querySelector("[data-goal-slides]");
  if (!(area instanceof HTMLElement)) {
    throw new Error("no slides area");
  }
  const fire = (
    type: "pointerdown" | "pointerup",
    x: number,
    y: number,
    pointerType = "touch"
  ) =>
    act(() => {
      area.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          clientX: x,
          clientY: y,
          isPrimary: true,
          pointerType,
        })
      );
    });
  return {
    /** A finger that goes down at (100, 100) and comes up `dx` sideways and `dy` down. */
    drag: (dx: number, dy = 0, pointerType = "touch") => {
      fire("pointerdown", 100, 100, pointerType);
      fire("pointerup", 100 + dx, 100 + dy, pointerType);
    },
    open: () =>
      host.querySelector('[data-goal-slide="open"]')?.textContent ?? "",
  };
}

afterEach(() => {
  while (unmounts.length > 0) {
    unmounts.pop()?.();
  }
});

describe("turning the goal with a swipe", () => {
  it("a swipe to the left opens the next goal and a swipe to the right the one before", () => {
    const view = mount();
    view.drag(-100);
    expect(view.open()).toBe("Beta");
    view.drag(100);
    expect(view.open()).toBe("Alfa");
  });

  it("turns at 48 px sideways and not at 47", () => {
    const view = mount();
    view.drag(-47);
    expect(view.open()).toBe("Alfa");
    view.drag(-48);
    expect(view.open()).toBe("Beta");
  });

  it("a short drag does not turn it, however flat it is", () => {
    const view = mount();
    view.drag(-20, 0);
    view.drag(30, 1);
    expect(view.open()).toBe("Alfa");
  });

  it("a drag more down than sideways is a scroll and does not turn it", () => {
    const view = mount();
    view.drag(-60, 60);
    view.drag(-60, 100);
    expect(view.open()).toBe("Alfa");
  });

  it("turns when it is sideways by 1,5 times what it is down, and not by less", () => {
    const view = mount();
    view.drag(-59, 40);
    expect(view.open()).toBe("Alfa");
    view.drag(-60, 40);
    expect(view.open()).toBe("Beta");
  });

  it("a mouse drag does not turn it", () => {
    const view = mount();
    view.drag(-100, 0, "mouse");
    expect(view.open()).toBe("Alfa");
  });
});
