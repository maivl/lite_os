import { LiteElement } from "./lite-element";
import type { Machine } from "../machine";

/**
 * Base for elements that mirror the machine.
 *
 * Every component had the same three pieces of boilerplate: a `bound` field, a
 * `re` handler that calls `requestUpdate`, and an `updated()` that re-points
 * the `change` listener when the `machine` property changes. That is a
 * correctness trap (failing to remove the old listener leaks one per swap), so
 * it lives here once.
 *
 * Subclasses declare the `machine` property and call `super.updated(changed)`.
 */
export class MachineElement extends LiteElement {
  declare machine: Machine;

  private bound?: Machine;
  private readonly re = () => this.requestUpdate();

  updated(changed: Map<string, unknown>) {
    if (changed.has("machine") && this.machine && this.machine !== this.bound) {
      this.bound?.removeEventListener("change", this.re);
      this.bound = this.machine;
      this.machine.addEventListener("change", this.re);
      this.onMachineBound?.(this.machine);
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.bound?.removeEventListener("change", this.re);
    this.bound = undefined;
  }

  /** Hook for setup that needs the machine, called once after it binds. */
  protected onMachineBound?: (machine: Machine) => void;
}
