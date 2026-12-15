import { MachineElement } from "./machine-element";
import { beginDrag, type DragHandle } from "./drag";

const MOBILE_MAX = 768;

/**
 * Base for components that draw a draggable desktop window.
 *
 * Every window has the same geometry: centre once, float inside the desk,
 * clamp on resize, and drag by a `[data-drag-handle]` using the shared
 * transform-based gesture (see drag.ts). Subclasses render one `[data-window]`
 * root (absolute, inside the desk) and one `[data-drag-handle]`; everything
 * else is handled here.
 */
export class WindowElement extends MachineElement {
  protected pos = { x: 0, y: 0 };
  protected moved = false;
  protected isMobile = false;
  private drag: DragHandle | null = null;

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
    window.addEventListener("resize", this.onWindowResize);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.drag?.cancel();
    this.drag = null;
    this.removeEventListener("pointerdown", this.onWindowPointerDown);
    window.removeEventListener("resize", this.onWindowResize);
  }

  /** Run after every render: keep the window inside the desk. */
  protected syncGeometry(): void {
    // While dragging, left/top stay at the drag origin and the movement lives
    // in transform; touching geometry here would double-apply the offset.
    if (this.drag?.active) return;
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
    const win = this.querySelector<HTMLElement>("[data-window]");
    const desk = this.parentElement;
    if (!win || !desk) return;
    const wr = win.getBoundingClientRect();
    const d = desk.getBoundingClientRect();
    if (!wr.width || !wr.height) return;
    this.moved = true;
    // The entrance animation fills forwards and would override a transform.
    win.getAnimations().forEach((a) => a.cancel());
    this.pos = { x: wr.left - d.left, y: wr.top - d.top };
    this.drag = beginDrag({
      el: win,
      event: e,
      bounds: d,
      x: this.pos.x,
      y: this.pos.y,
      width: wr.width,
      height: wr.height,
      grabX: e.clientX - wr.left,
      grabY: e.clientY - wr.top,
      onMove: (p) => {
        this.pos = { x: p.x, y: p.y };
      },
      onEnd: (p) => {
        this.pos = { x: p.x, y: p.y };
        win.style.left = `${this.pos.x}px`;
        win.style.top = `${this.pos.y}px`;
        this.drag = null;
      },
      onCancel: () => {
        this.drag = null;
      },
    });
  };

  private onWindowResize = () => {
    this.drag?.cancel();
    this.isMobile = window.innerWidth <= MOBILE_MAX;
    this.syncGeometry();
    this.onDeskResized?.();
  };

  /** Hook after a viewport resize and re-clamp (e.g. refit an xterm). */
  protected onDeskResized?: () => void;
}
