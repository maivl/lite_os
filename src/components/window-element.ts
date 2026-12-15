import { MachineElement } from "./machine-element";

const MOBILE_MAX = 768;

/**
 * Base for components that draw a draggable desktop window.
 *
 * Two windows (the terminal and the file manager) each reimplemented the same
 * geometry: centre once, float inside the desk, clamp on resize, and drag by a
 * `[data-drag-handle]`. That lives here so a window only renders its content.
 *
 * Subclasses render one `[data-window]` root (absolute, inside the desk) and
 * one `[data-drag-handle]` in its title bar. Everything else — measuring, the
 * pointer listeners, mobile behaviour — is handled.
 */
export class WindowElement extends MachineElement {
  protected pos = { x: 0, y: 0 };
  protected moved = false;
  protected isMobile = false;
  private drag = { active: false, dx: 0, dy: 0 };

  /** A window only drags when it is not maximized/fullscreen; default: yes. */
  protected get canDrag(): boolean {
    return !this.isMobile;
  }

  /** Nudge the initial centred position, so stacked windows do not overlap. */
  protected get centerOffset(): { x: number; y: number } {
    return { x: 0, y: 0 };
  }

  connectedCallback() {
    super.connectedCallback();
    this.isMobile = window.innerWidth <= MOBILE_MAX;
    this.addEventListener("pointerdown", this.onWindowPointerDown);
    window.addEventListener("pointermove", this.onWindowPointerMove);
    window.addEventListener("pointerup", this.onWindowPointerUp);
    window.addEventListener("resize", this.onWindowResize);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.removeEventListener("pointerdown", this.onWindowPointerDown);
    window.removeEventListener("pointermove", this.onWindowPointerMove);
    window.removeEventListener("pointerup", this.onWindowPointerUp);
    window.removeEventListener("resize", this.onWindowResize);
  }

  /** Run after every render: keep the window inside the desk. */
  protected syncGeometry(): void {
    const win = this.querySelector<HTMLElement>("[data-window]");
    const desk = this.parentElement;
    if (!win || !desk) return;

    if (!this.canDrag) {
      win.style.left = "";
      win.style.top = "";
      return;
    }

    const d = desk.getBoundingClientRect();
    const w = win.getBoundingClientRect();
    if (!w.width) return;
    if (!this.moved) {
      const o = this.centerOffset;
      this.pos = { x: (d.width - w.width) / 2 + o.x, y: Math.max(24, (d.height - w.height) / 2 + o.y) };
    }
    const maxX = Math.max(0, d.width - w.width);
    const maxY = Math.max(0, d.height - w.height);
    this.pos = {
      x: Math.min(Math.max(0, this.pos.x), maxX),
      y: Math.min(Math.max(0, this.pos.y), maxY),
    };
    win.style.left = `${this.pos.x}px`;
    win.style.top = `${this.pos.y}px`;
  }

  /** Clamp the window to the desk without moving a never-dragged one. */
  protected clampGeometry(): void {
    this.syncGeometry();
  }

  private onWindowPointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (!target.closest("[data-drag-handle]")) return;
    if (target.closest("lion-button, button, input, select, textarea, a")) return;
    if (!this.canDrag) return;
    this.moved = true;
    const desk = this.parentElement?.getBoundingClientRect();
    this.drag = {
      active: true,
      dx: e.clientX - (desk?.left ?? 0) - this.pos.x,
      dy: e.clientY - (desk?.top ?? 0) - this.pos.y,
    };
    e.preventDefault();
  };

  private onWindowPointerMove = (e: PointerEvent) => {
    if (!this.drag.active) return;
    if ((e.buttons & 1) === 0) {
      this.drag.active = false;
      return;
    }
    const desk = this.parentElement?.getBoundingClientRect();
    this.pos = {
      x: e.clientX - (desk?.left ?? 0) - this.drag.dx,
      y: e.clientY - (desk?.top ?? 0) - this.drag.dy,
    };
    this.syncGeometry();
  };

  private onWindowPointerUp = () => {
    this.drag.active = false;
  };

  private onWindowResize = () => {
    this.isMobile = window.innerWidth <= MOBILE_MAX;
    this.syncGeometry();
    this.onDeskResized?.();
  };

  /** Hook after a viewport resize and re-clamp (e.g. refit an xterm). */
  protected onDeskResized?: () => void;
}
