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
  private drag = {
    active: false,
    dx: 0,
    dy: 0,
    baseX: 0,
    baseY: 0,
    deskLeft: 0,
    deskTop: 0,
    deskW: 0,
    deskH: 0,
    winW: 0,
    winH: 0,
  };
  private dragEl: HTMLElement | null = null;
  private dragFrame = 0;
  private pendingDrag: PointerEvent | null = null;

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
    if (this.dragFrame) { cancelAnimationFrame(this.dragFrame); this.dragFrame = 0; }
    this.pendingDrag = null;
    this.drag.active = false;
    this.removeEventListener("pointerdown", this.onWindowPointerDown);
    window.removeEventListener("pointermove", this.onWindowPointerMove);
    window.removeEventListener("pointerup", this.onWindowPointerUp);
    window.removeEventListener("resize", this.onWindowResize);
  }

  /** Run after every render: keep the window inside the desk. */
  protected syncGeometry(): void {
    // While dragging, left/top stay at the drag origin and the movement lives
    // in transform; touching geometry here would double-apply the offset.
    if (this.drag.active) return;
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
    this.dragEl = win;
    this.pos = { x: wr.left - d.left, y: wr.top - d.top };
    this.drag = {
      active: true,
      dx: e.clientX - wr.left,
      dy: e.clientY - wr.top,
      baseX: this.pos.x,
      baseY: this.pos.y,
      deskLeft: d.left,
      deskTop: d.top,
      deskW: d.width,
      deskH: d.height,
      winW: wr.width,
      winH: wr.height,
    };
    win.style.transform = "";
    win.setAttribute("data-dragging", "");
    win.setPointerCapture?.(e.pointerId);
    e.preventDefault();
  };

  private applyDrag(e: PointerEvent) {
    const d = this.drag;
    const win = this.dragEl;
    if (!d.active || !win) return;
    const maxX = Math.max(0, d.deskW - d.winW);
    const maxY = Math.max(0, d.deskH - d.winH);
    const x = Math.min(Math.max(0, e.clientX - d.deskLeft - d.dx), maxX);
    const y = Math.min(Math.max(0, e.clientY - d.deskTop - d.dy), maxY);
    this.pos = { x, y };
    win.style.transform = `translate3d(${x - d.baseX}px, ${y - d.baseY}px, 0)`;
  }

  private finishDrag() {
    if (!this.drag.active) return;
    if (this.pendingDrag) {
      const ev = this.pendingDrag;
      this.pendingDrag = null;
      this.applyDrag(ev);
    }
    if (this.dragFrame) { cancelAnimationFrame(this.dragFrame); this.dragFrame = 0; }
    const win = this.dragEl;
    this.drag.active = false;
    this.dragEl = null;
    if (!win) return;
    win.style.left = `${this.pos.x}px`;
    win.style.top = `${this.pos.y}px`;
    win.style.transform = "";
    win.removeAttribute("data-dragging");
  }

  private onWindowPointerMove = (e: PointerEvent) => {
    if (!this.drag.active) return;
    if ((e.buttons & 1) === 0) {
      this.finishDrag();
      return;
    }
    this.pendingDrag = e;
    if (this.dragFrame) return;
    this.dragFrame = requestAnimationFrame(() => {
      this.dragFrame = 0;
      const ev = this.pendingDrag;
      this.pendingDrag = null;
      if (ev) this.applyDrag(ev);
    });
  };

  private onWindowPointerUp = () => {
    this.finishDrag();
  };

  private onWindowResize = () => {
    this.finishDrag();
    this.isMobile = window.innerWidth <= MOBILE_MAX;
    this.syncGeometry();
    this.onDeskResized?.();
  };

  /** Hook after a viewport resize and re-clamp (e.g. refit an xterm). */
  protected onDeskResized?: () => void;
}
