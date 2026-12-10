import { describe, expect, it, vi } from "vitest";
import { createListenerSet } from "./listener-set";

describe("createListenerSet", () => {
  it("emit chama cada ouvinte uma vez", () => {
    const changes = createListenerSet();
    const first = vi.fn();
    const second = vi.fn();
    changes.subscribe(first);
    changes.subscribe(second);
    changes.emit();
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("depois do stop devolvido, o ouvinte não é chamado", () => {
    const changes = createListenerSet();
    const heard = vi.fn();
    const stop = changes.subscribe(heard);
    changes.emit();
    stop();
    changes.emit();
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("dois conjuntos criados não se ouvem", () => {
    const one = createListenerSet();
    const other = createListenerSet();
    const heardOne = vi.fn();
    const heardOther = vi.fn();
    one.subscribe(heardOne);
    other.subscribe(heardOther);
    one.emit();
    expect(heardOne).toHaveBeenCalledTimes(1);
    expect(heardOther).not.toHaveBeenCalled();
  });

  it("o mesmo ouvinte inscrito duas vezes é chamado uma vez", () => {
    const changes = createListenerSet();
    const heard = vi.fn();
    changes.subscribe(heard);
    changes.subscribe(heard);
    changes.emit();
    expect(heard).toHaveBeenCalledTimes(1);
  });
});
