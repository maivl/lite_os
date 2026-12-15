import { html, nothing } from "lit";
import { MachineElement } from "./machine-element";
import { beginDrag, beginPointerSession, type DragHandle } from "./drag";
import type { Machine } from "../machine";
import {
  NOTE_COLORS,
  NOTE_INKS,
  NOTE_MIN_W,
  NOTE_MAX_W,
  NOTE_MIN_H,
  NOTE_MAX_H,
  NOTE_DEFAULT_W,
  NOTE_DEFAULT_H,
  type NoteColor,
  type NoteInk,
  type Sticker,
} from "../stickers";
import { pinGlyph, topGlyph, orderGlyph, trashGlyph, archiveGlyph, stickerGlyph, gridGlyph, stackGlyph, gitGlyph, docGlyph } from "./sticker-icons";
import { noteFilename } from "../git-settings";
import { applyMarkdown } from "./markdown-view";

const NOTE_BG: Record<NoteColor, string> = {
  paper: "oklch(0.97 0.02 95)",
  sky: "oklch(0.94 0.04 235)",
  mint: "oklch(0.95 0.04 165)",
  lilac: "oklch(0.94 0.04 300)",
  rose: "oklch(0.95 0.04 15)",
  amber: "oklch(0.96 0.05 80)",
};

const NOTE_INK: Record<NoteInk, string> = {
  ink: "oklch(0.25 0 0)",
  slate: "oklch(0.45 0.03 250)",
  crimson: "oklch(0.48 0.17 22)",
  azure: "oklch(0.45 0.14 250)",
  forest: "oklch(0.42 0.12 150)",
  plum: "oklch(0.42 0.13 320)",
};

const swatch = (c: NoteColor) => NOTE_BG[c];
const inkSwatch = (c: NoteInk) => NOTE_INK[c];

/** Drag snapping: edges/centres within this many px snap together. */
const SNAP = 10;

/** How far a hovered stacked note slides left. Fixed, so the desk stays still. */
const PEEK_SHIFT = 225;

interface Box {
  l: number;
  t: number;
  w: number;
  h: number;
}

/**
 * <liteos-stickers> — desktop sticky notes.
 *
 * Notes are drawn in two layers so their stacking matches how a desktop note
 * behaves: by default a note sits *under* the windows (behind the terminal,
 * `z-[5]`), and "bring to top" lifts it above them (`z-[70]`). The desk itself
 * is pointer-transparent, so an empty spot passes a click through to the note
 * underneath, while the terminal window keeps its own pointer events.
 *
 * Positions are fractions of the desk (see stickers.ts), so a layout lands in
 * the same relative place on any window size. A note is text you double-click
 * into; drag it by its body; resize it from the bottom-right corner; pin it to
 * lock it in place. While dragging, a note snaps its edges and centre to nearby
 * notes.
 *
 * The picker is a popover from the dock: a real panel with a border and its own
 * background, not a floating shadow, so it reads on the white desk.
 */
export class LiteOSStickers extends MachineElement {
  static properties = {
    machine: { attribute: false },
    confirmingDelete: { state: true },
    hoverPeek: { state: true },
    heldPeek: { state: true },
    deskMenu: { state: true },
    noteMenu: { state: true },
  };

  declare machine: Machine;
  /** Note id whose delete is awaiting a second click to confirm. */
  declare confirmingDelete: string | null;
  /**
   * Stacked cards slide out to the left while hovered, and stay out after a
   * click. Hover and click are tracked separately so moving the cursor away
   * from a clicked card does not snap it back; only a desk press does.
   */
  declare hoverPeek: string | null;
  declare heldPeek: string | null;
  /** Desktop right-click menu, positioned at the cursor. */
  declare deskMenu: { x: number; y: number } | null;
  /** Per-note right-click menu, positioned at the cursor. */
  declare noteMenu: { x: number; y: number; id: string } | null;

  private drag: DragHandle | null = null;
  private resizing: DragHandle | null = null;
  private resize: {
    id: string;
    el: HTMLElement;
    startX: number;
    startY: number;
    w: number;
    h: number;
    posW: number;
    posH: number;
    left: number;
    top: number;
    deskWidth: number;
    deskHeight: number;
  } | null = null;
  private editingStarted: string | null = null;
  /**
   * Snap targets for the current drag, measured once on pointerdown. Re-measuring
   * every pointermove meant a getBoundingClientRect (+ getComputedStyle) for every
   * note and window on every frame — pure layout thrash. Nothing moves during a
   * drag except the note under the cursor, so this is measured at the start.
   */
  private snapTargets: { x: number[]; y: number[] } | null = null;
  /** Fixed overlay for alignment guides; created lazily, moved with transforms. */
  private guideHost: HTMLDivElement | null = null;
  private guideV: HTMLDivElement[] = [];
  private guideH: HTMLDivElement[] = [];
  /** Frontmost stacked card, refreshed each render; it never slides out. */
  private stackTop: string | null = null;

  constructor() {
    super();
    // Lit state lives in accessors on the prototype; assigning class fields
    // would shadow them and Lit refuses to update. Initialise in the ctor.
    this.confirmingDelete = null;
    this.hoverPeek = null;
    this.heldPeek = null;
    this.noteMenu = null;
    this.deskMenu = null;
  }

  connectedCallback() {
    super.connectedCallback();
    this.addEventListener("pointerdown", this.onPointerDown);
    this.addEventListener("dblclick", this.onDblClick);
    this.addEventListener("click", this.onClick);
    this.addEventListener("blur", this.onBlur, true);
    this.addEventListener("keydown", this.onKeyDown);
    // Capture-phase so a press on the desk or elsewhere ends the edit even
    // though those events never reach this layer (it sits above the desk and is
    // pointer-events-none on empty space).
    window.addEventListener("pointerdown", this.onWindowPointerDown, true);
    window.addEventListener("pointermove", this.onHoverMove);
    window.addEventListener("contextmenu", this.onWindowContextMenu, true);
    window.addEventListener("keydown", this.onWindowKeyDown);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.removeEventListener("pointerdown", this.onPointerDown);
    this.removeEventListener("dblclick", this.onDblClick);
    this.removeEventListener("click", this.onClick);
    this.removeEventListener("blur", this.onBlur, true);
    this.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("pointerdown", this.onWindowPointerDown, true);
    window.removeEventListener("pointermove", this.onHoverMove);
    window.removeEventListener("contextmenu", this.onWindowContextMenu, true);
    window.removeEventListener("keydown", this.onWindowKeyDown);
    this.drag?.cancel();
    this.drag = null;
    this.resizing?.cancel();
    this.resizing = null;
    this.resize = null;
    this.snapTargets = null;
    this.hideGuides();
    this.destroyGuides();
  }

  updated(changed: Map<string, unknown>) {
    super.updated(changed);
    this.syncEditing();
  }

  private deskRect(): DOMRect | null {
    const desk = document.getElementById("desktop");
    return desk ? desk.getBoundingClientRect() : null;
  }

  private elOf(id: string): HTMLElement | null {
    return this.querySelector<HTMLElement>(`[data-sticker][data-id="${id}"]`);
  }

  // ── pointer: drag + resize + snap ──────────────────────────
  private onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;

    // Keep focus on the note body when a control is pressed, so the editor
    // does not blur and unmount the control before its click lands. The actual
    // action runs in onClick, which keyboard activation also fires.
    if (target.closest("[data-note-color], [data-note-ink], [data-pin], [data-top], [data-archive], [data-delete]")) {
      e.preventDefault();
      return;
    }

    const el = target.closest<HTMLElement>("[data-sticker]");
    if (!el || !el.dataset.id) return;
    const s = this.machine.stickers.find((x) => x.id === el.dataset.id);
    if (!s) return;

    // Resize handle: corner grip. A pinned or stacked note is locked.
    if (target.closest("[data-resize]")) {
      if (s.pinned || s.stacked) return;
      const dr = this.deskRect();
      if (!dr) return;
      e.preventDefault();
      e.stopPropagation();
      // Anchor the top-left: the note grows down-right, its start x/y never move.
      const w0 = el.offsetWidth;
      const h0 = el.offsetHeight;
      this.resize = {
        id: s.id,
        el,
        startX: e.clientX,
        startY: e.clientY,
        w: w0,
        h: h0,
        posW: w0,
        posH: h0,
        left: el.offsetLeft,
        top: el.offsetTop,
        deskWidth: dr.width,
        deskHeight: dr.height,
      };
      this.buildSnapTargets(s.id);
      this.syncGuideHost(dr);
      this.resizing = beginPointerSession({
        el,
        event: e,
        attribute: "data-resizing",
        preventDefault: false,
        onFrame: (ev) => this.applyResize(ev),
        onEnd: () => this.finishResize(),
        onCancel: () => {
          this.resizing = null;
          this.resize = null;
          this.snapTargets = null;
          el.style.width = "";
          el.style.height = "";
          this.hideGuides();
        },
      });
      return;
    }

    // The filename is selectable text, not a drag handle; letting the drag start
    // here would preventDefault and swallow the selection.
    if (target.tagName === "TEXTAREA" || target.closest("button, [data-note-filename]")) return;
    if (s.pinned) return;

    // A buried card is only a strip behind the one above it, so the first press
    // slides it out; dragging begins on the next press, when the whole card is
    // under the pointer. The front card is already exposed — it drags at once.
    if (s.stacked && s.id !== this.stackTop && this.heldPeek !== s.id) {
      this.holdPeek(s.id);
      e.preventDefault();
      return;
    }

    // A stacked note stays in the corner — no drag, no resize.
    // Use the right-click menu (Stack out of corner) to unstack first.
    if (s.stacked) {
      e.preventDefault();
      return;
    }

    const desk = this.deskRect();
    if (!desk) return;
    const rect = el.getBoundingClientRect();
    this.buildSnapTargets(s.id);
    this.syncGuideHost(desk);
    let guideX: number | null = null;
    let guideY: number | null = null;
    this.drag = beginDrag({
      el,
      event: e,
      bounds: desk,
      x: rect.left - desk.left,
      y: rect.top - desk.top,
      width: rect.width,
      height: rect.height,
      grabX: e.clientX - rect.left,
      grabY: e.clientY - rect.top,
      constrain: (raw, ctx) => {
        let x = raw.x;
        let y = raw.y;
        const v = this.nearestLine(this.snapTargets?.x ?? [], [x, x + ctx.width / 2, x + ctx.width]);
        const hz = this.nearestLine(this.snapTargets?.y ?? [], [y, y + ctx.height / 2, y + ctx.height]);
        if (v) x += v.d;
        if (hz) y += hz.d;
        guideX = v?.line ?? null;
        guideY = hz?.line ?? null;
        return { point: { x, y } };
      },
      onMove: () => {
        this.showGuides({ width: desk.width, height: desk.height }, guideX, guideY);
      },
      onEnd: (point, moved) => {
        this.drag = null;
        this.snapTargets = null;
        this.hideGuides();
        if (moved && desk.width && desk.height) {
          this.machine.moveSticker(s.id, Math.min(1, Math.max(0, point.x / desk.width)), Math.min(1, Math.max(0, point.y / desk.height)));
        }
      },
      onCancel: () => {
        this.drag = null;
        this.snapTargets = null;
        this.hideGuides();
      },
    });
  };

  /**
   * Measure every other note and visible window once, at drag start.
   * Reference edges (desk border) are added from the live desk rect in `snap`.
   */
  private buildSnapTargets(excludeId: string) {
    const rect = this.deskRect();
    if (!rect) { this.snapTargets = null; return; }
    const xs: number[] = [0, rect.width];
    const ys: number[] = [0, rect.height];
    const add = (b: Box) => {
      xs.push(b.l, b.l + b.w / 2, b.l + b.w);
      ys.push(b.t, b.t + b.h / 2, b.t + b.h);
    };

    for (const s of this.machine.stickers) {
      if (s.id === excludeId) continue;
      const o = this.elOf(s.id);
      if (!o) continue;
      const r = o.getBoundingClientRect();
      add({ l: r.left - rect.left, t: r.top - rect.top, w: r.width, h: r.height });
    }
    for (const win of document.querySelectorAll<HTMLElement>("[data-window]")) {
      if (win.offsetParent === null || getComputedStyle(win).visibility === "hidden") continue;
      const wr = win.getBoundingClientRect();
      if (wr.width < 2 || wr.height < 2) continue;
      add({ l: wr.left - rect.left, t: wr.top - rect.top, w: wr.width, h: wr.height });
    }
    this.snapTargets = { x: xs, y: ys };
  }

  /** End the current edit when the press lands outside the edited note. */
  private onWindowPointerDown = (e: PointerEvent) => {
    const target = e.target as HTMLElement;
    // An armed delete only survives a press on its own button; pressing
    // anywhere else disarms it.
    if (this.confirmingDelete && !target.closest(`[data-delete="${this.confirmingDelete}"]`)) {
      this.confirmingDelete = null;
      this.requestUpdate();
    }

    // A press on bare desk releases a held-out card and closes the desk menu.
    // Presses inside a note keep it out (that is how the note stays readable);
    // a press on the menu itself must survive so its item can fire.
    if (!target.closest("[data-sticker]") && !target.closest("[data-note-menu]")) {
      if (this.heldPeek || this.hoverPeek) {
        this.heldPeek = null;
        this.hoverPeek = null;
        this.requestUpdate();
      }
      if (this.deskMenu && !target.closest("[data-desk-menu]")) {
        this.deskMenu = null;
        this.requestUpdate();
      }
    }
    // Close the per-note menu on any press outside it.
    if (this.noteMenu && !target.closest("[data-note-menu]")) {
      this.noteMenu = null;
      this.requestUpdate();
    }

    const editingId = this.machine?.editingId;
    if (!editingId) return;
    // A press on the note's own controls is handled by click, not here.
    if (target.closest("[data-note-color], [data-note-ink], [data-pin], [data-top], [data-archive], [data-delete]")) return;
    const body = this.elOf(editingId)?.querySelector<HTMLTextAreaElement>("textarea[data-note-text]");
    if (body && body.contains(target)) return;
    if (body) this.saveNoteBody(editingId, body);
    this.machine.editSticker(null);
  };

  private onHoverMove = (e: PointerEvent) => {
    // Hover only matters between gestures; a pointer held down while dragging a
    // window or resizing should not also pull stacked notes out.
    if (e.buttons !== 0) return;
    if (!this.drag && !this.resizing) this.updateHover(e);
  };

  private applyResize(e: PointerEvent) {
    const r = this.resize;
    if (!r) return;
    const el = r.el;
    // Growth is bounded both by the size limits and by the desk edge, so a
    // note can never be dragged past the right/bottom of the window.
    const maxW = Math.min(NOTE_MAX_W, r.deskWidth - r.left);
    const maxH = Math.min(NOTE_MAX_H, r.deskHeight - r.top);
    let w = Math.min(maxW, Math.max(NOTE_MIN_W, r.w + (e.clientX - r.startX)));
    let h = Math.min(maxH, Math.max(NOTE_MIN_H, r.h + (e.clientY - r.startY)));

    // Snap the moving right/bottom edges to nearby notes, then fall back to
    // the default size so a note can be squared up by eye.
    const gx = this.nearestLine(this.snapTargets?.x ?? [], [r.left + w]);
    const gy = this.nearestLine(this.snapTargets?.y ?? [], [r.top + h]);
    if (gx) w = Math.min(maxW, Math.max(NOTE_MIN_W, w + gx.d));
    else if (Math.abs(w - NOTE_DEFAULT_W) <= SNAP) w = NOTE_DEFAULT_W;
    if (gy) h = Math.min(maxH, Math.max(NOTE_MIN_H, h + gy.d));
    else if (Math.abs(h - NOTE_DEFAULT_H) <= SNAP) h = NOTE_DEFAULT_H;

    r.posW = w;
    r.posH = h;
    el.style.width = `${w}px`;
    el.style.height = `${h}px`;
    this.showGuides({ width: r.deskWidth, height: r.deskHeight }, gx?.line ?? null, gy?.line ?? null);
  }

  private finishResize() {
    const r = this.resize;
    this.resizing = null;
    this.resize = null;
    this.snapTargets = null;
    this.hideGuides();
    if (!r) return;
    r.el.style.width = "";
    r.el.style.height = "";
    this.machine.resizeSticker(r.id, r.posW, r.posH);
  }

  /** Closest target line within SNAP of any value; returns its delta and coordinate. */
  private nearestLine(lines: number[], values: number[]): { d: number; line: number } | null {
    let best: { d: number; line: number } | null = null;
    for (const line of lines) {
      for (const v of values) {
        const d = line - v;
        if (Math.abs(d) > SNAP) continue;
        if (!best || Math.abs(d) < Math.abs(best.d)) best = { d, line };
      }
    }
    return best;
  }

  /** A fixed overlay clipped to the desk; one line per axis, moved by transform. */
  private ensureGuides(): { host: HTMLDivElement; v: HTMLDivElement; h: HTMLDivElement } {
    if (!this.guideHost) {
      const host = document.createElement("div");
      host.setAttribute("aria-hidden", "true");
      host.style.cssText = "position:fixed;z-index:90;pointer-events:none;overflow:hidden;";
      const v = document.createElement("div");
      v.style.cssText =
        "position:absolute;top:0;height:100%;width:1px;opacity:0;transform:translateX(-9999px);" +
        "background:color-mix(in oklab, var(--k-accent) 42%, transparent);transition:opacity 90ms cubic-bezier(0.4,0,0.2,1);";
      const h = document.createElement("div");
      h.style.cssText =
        "position:absolute;left:0;width:100%;height:1px;opacity:0;transform:translateY(-9999px);" +
        "background:color-mix(in oklab, var(--k-accent) 42%, transparent);transition:opacity 90ms cubic-bezier(0.4,0,0.2,1);";
      host.append(v, h);
      this.guideHost = host;
      this.guideV = [v];
      this.guideH = [h];
      document.body.appendChild(host);
    }
    return { host: this.guideHost, v: this.guideV[0], h: this.guideH[0] };
  }

  /** Show or hide the two guides for the current frame (desk-local coordinates). */
  private showGuides(rect: { width: number; height: number }, vx: number | null, hy: number | null) {
    const { v, h } = this.ensureGuides();
    // A line on the desk border is not a useful hint; only interior lines show.
    const showV = vx !== null && vx > 0.5 && vx < rect.width - 0.5;
    const showH = hy !== null && hy > 0.5 && hy < rect.height - 0.5;
    v.style.transform = `translateX(${Math.round(vx ?? 0)}px)`;
    h.style.transform = `translateY(${Math.round(hy ?? 0)}px)`;
    v.style.opacity = showV ? "1" : "0";
    h.style.opacity = showH ? "1" : "0";
  }

  /**
   * Size the guide overlay to the desk once per gesture. Doing this every frame
   * would write width/height on a fixed element and force a reflow; the lines
   * themselves only ever change transform and opacity, which stay on the
   * compositor.
   */
  private syncGuideHost(rect: DOMRect) {
    const { host } = this.ensureGuides();
    host.style.left = `${rect.left}px`;
    host.style.top = `${rect.top}px`;
    host.style.width = `${rect.width}px`;
    host.style.height = `${rect.height}px`;
  }

  private hideGuides() {
    if (!this.guideHost) return;
    this.guideV.forEach((v) => (v.style.opacity = "0"));
    this.guideH.forEach((h) => (h.style.opacity = "0"));
  }

  private destroyGuides() {
    this.guideHost?.remove();
    this.guideHost = null;
    this.guideV = [];
    this.guideH = [];
  }

  // ── interaction ────────────────────────────────────────────
  /**
   * Stacked cards are hit-tested from pointer position rather than pointerover:
   * a card slides out from under the cursor, so DOM hover would drop the moment
   * it translates. Each peeked card's box is checked in both its resting and
   * slid-out place, so following the card with the pointer keeps it open.
   */
  private updateHover(e: PointerEvent) {
    const desk = this.deskRect();
    if (!desk) return;
    // A window (or any other overlay: boot screen, dock, dialog) covering the
    // pile steals the pointer. Only peek when the pointer is actually on a
    // sticker/menu or on bare desk, not through something sitting above it.
    const hit = document.elementFromPoint(e.clientX, e.clientY);
    const onSticker = !!hit?.closest("[data-sticker], [data-note-menu]");
    const onBareDesk =
      !hit || !!hit.closest(".kde-wallpaper") || hit.matches("#app, body, html");
    if (!onSticker && !onBareDesk) {
      if (this.hoverPeek !== null) {
        this.hoverPeek = null;
        this.requestUpdate();
      }
      return;
    }
    let best: { id: string; z: number } | null = null;
    for (const s of this.machine.deskNotes) {
      if (!s.stacked) continue;
      // Geometry comes from the model, not the live box: a mid-slide transform
      // would otherwise shrink the hit area out from under the pointer and make
      // the card flicker open and shut.
      const w = s.w ?? NOTE_DEFAULT_W;
      const h = s.h ?? NOTE_DEFAULT_H;
      const left = desk.left + s.x * desk.width;
      const top = desk.top + s.y * desk.height;
      const shift = s.id === this.heldPeek || s.id === this.hoverPeek ? PEEK_SHIFT : 0;
      const inRest = e.clientX >= left && e.clientX <= left + w && e.clientY >= top && e.clientY <= top + h;
      const inPeek =
        e.clientX >= left - shift && e.clientX <= left + w - shift &&
        e.clientY >= top && e.clientY <= top + h;
      if (!inRest && !inPeek) continue;
      if (!best || (s.z ?? 0) > best.z) best = { id: s.id, z: s.z ?? 0 };
    }
    const id = best?.id ?? null;
    if (id !== this.hoverPeek) {
      this.hoverPeek = id;
      this.requestUpdate();
    }
  }

  /**
   * A click on a stacked card holds it open, so it can be read without keeping
   * the pointer on it. Clicking bare desk releases it (see onWindowPointerDown).
   */
  private holdPeek(id: string | null) {
    if (this.heldPeek === id) return;
    this.heldPeek = id;
    this.requestUpdate();
  }

  /**
   * Desktop context menu. Only bare desk counts: presses on a note, a window or
   * the dock keep their own menus, so this walks up and bails when the target
   * is inside any of those.
   */
  private onWindowContextMenu = (e: MouseEvent) => {
    const target = e.target as HTMLElement;
    const onDesk = !!target.closest("#desktop, .kde-wallpaper");
    const onNoteEl = target.closest<HTMLElement>("[data-sticker]");
    const onWindow = !!target.closest("[data-window]");
    const onMenu = !!target.closest("[role=menu]");
    // Right-click on a note: open the per-note menu.
    if (onNoteEl && !onWindow && !onMenu) {
      e.preventDefault();
      this.deskMenu = null;
      this.noteMenu = { x: e.clientX, y: e.clientY, id: onNoteEl.dataset.id! };
      this.requestUpdate();
      return;
    }
    if (!onDesk || onWindow || onMenu) {
      if (this.deskMenu) { this.deskMenu = null; this.requestUpdate(); }
      if (this.noteMenu) { this.noteMenu = null; this.requestUpdate(); }
      return;
    }
    e.preventDefault();
    this.noteMenu = null;
    this.deskMenu = { x: e.clientX, y: e.clientY };
    this.requestUpdate();
  };

  private onWindowKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape" && (this.deskMenu || this.noteMenu)) {
      this.deskMenu = null;
      this.noteMenu = null;
      this.requestUpdate();
    }
  };

  /** Run a desk-menu entry: the menu closes first, then the action fires. */
  private onDeskMenuClick = (e: Event) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-desk-menu-item]");
    if (!btn) return;
    const id = btn.dataset.deskMenuItem;
    // The note lands where the cursor is as the item is clicked. A keyboard
    // activation reports (0,0), so fall back to the point the menu opened at.
    const click = e as MouseEvent;
    const at = click.clientX || click.clientY ? { x: click.clientX, y: click.clientY } : this.deskMenu;
    this.deskMenu = null;
    this.requestUpdate();
    const m = this.machine;
    if (!m) return;
    switch (id) {
      case "new-note": m.newNote(at ? this.noteSpotAt(at) : undefined); break;
      case "arrange-grid": m.arrangeNotesGrid(); break;
      case "notes-git": m.toggleNoteGit(); break;
      case "push-notes": void m.gitSyncAll(); break;
    }
  };

  /**
   * Turn a screen point into the fraction a note is placed by, so the cursor
   * lands inside the note's text area rather than on its top-left border: the
   * card is offset up-left from the click to clear the note's padding.
   * Clamped so the whole card stays on the desk.
   */
  private noteSpotAt(at: { x: number; y: number }): { x: number; y: number } {
    const desk = this.deskRect();
    if (!desk || !desk.width || !desk.height) return { x: 0.5, y: 0.4 };
    const maxX = Math.max(0, 1 - NOTE_DEFAULT_W / desk.width);
    const maxY = Math.max(0, 1 - NOTE_DEFAULT_H / desk.height);
    return {
      x: Math.min(maxX, Math.max(0, (at.x - desk.left - 24) / desk.width)),
      y: Math.min(maxY, Math.max(0, (at.y - desk.top - 48) / desk.height)),
    };
  }

  private onDblClick = (e: Event) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-sticker]");
    if (!el || !el.dataset.id) return;
    // A pinned note is locked: it cannot be opened for editing.
    if (this.machine.stickers.find((s) => s.id === el.dataset.id)?.pinned) return;
    this.machine.editSticker(el.dataset.id);
  };

  private onClick = (e: Event) => {
    const target = e.target as HTMLElement;

    // The desk menu's single item closes the menu (see onDeskMenuClick).
    if (target.closest("[data-desk-menu-item]")) {
      this.onDeskMenuClick(e);
      return;
    }
    // The per-note menu item closes the menu (see onNoteMenuClick).
    if (target.closest("[data-note-menu-item]")) {
      this.onNoteMenuClick(e);
      return;
    }

    // A click on a stacked card pins it out until the desk is pressed. Any
    // click on a control inside it still works as before, so this comes last
    // (see the early returns below).
    const colorBtn = target.closest<HTMLElement>("[data-note-color]");
    if (colorBtn) {
      const id = colorBtn.dataset.stickerId;
      const color = colorBtn.dataset.noteColor as NoteColor | undefined;
      if (id && color) this.machine.updateNote(id, { color });
      return;
    }
    const inkBtn = target.closest<HTMLElement>("[data-note-ink]");
    if (inkBtn) {
      const id = inkBtn.dataset.stickerId;
      const ink = inkBtn.dataset.noteInk as NoteInk | undefined;
      if (id && ink) this.machine.updateNote(id, { ink });
      return;
    }
    const top = target.closest<HTMLElement>("[data-top]");
    if (top) {
      const id = top.dataset.top;
      if (id) {
        const s = this.machine.stickers.find((x) => x.id === id);
        if (s?.pinned) return;
        // Dropping a note back behind the windows should not leave a caret on
        // it that the user can no longer see or reach.
        if (s?.onTop && this.machine.editingId === id) this.machine.editSticker(null);
        this.machine.toggleOnTop(id);
      }
      return;
    }
    const pin = target.closest<HTMLElement>("[data-pin]");
    if (pin) {
      const id = pin.dataset.pin;
      if (!id) return;
      const s = this.machine.stickers.find((x) => x.id === id);
      // Pinning locks the note, so leave the editor before it becomes read-only.
      if (s && !s.pinned) {
        if (this.machine.editingId === id) this.machine.editSticker(null);
        if (this.confirmingDelete === id) { this.confirmingDelete = null; this.requestUpdate(); }
      }
      this.machine.togglePin(id);
      return;
    }
    const archive = target.closest<HTMLElement>("[data-archive]");
    if (archive) {
      const id = archive.dataset.archive;
      if (!id) return;
      if (this.machine.stickers.find((x) => x.id === id)?.pinned) return;
      this.machine.archiveSticker(id);
      return;
    }
    const del = target.closest<HTMLElement>("[data-delete]");
    if (del) {
      const id = del.dataset.delete;
      if (!id) return;
      if (this.machine.stickers.find((x) => x.id === id)?.pinned) return;
      if (this.confirmingDelete === id) {
        // Second click confirms: drop the note and its file.
        this.confirmingDelete = null;
        this.machine.removeSticker(id);
        this.requestUpdate();
      } else {
        // First click only arms the button; clicking anything else cancels.
        this.confirmingDelete = id;
        window.setTimeout(() => {
          if (this.confirmingDelete === id) {
            this.confirmingDelete = null;
            this.requestUpdate();
          }
        }, 5000);
        this.requestUpdate();
      }
      return;
    }

    // Nothing above matched: a plain click on a buried card holds it out. The
    // front card is already clear, so it has nothing to pin.
    const el = target.closest<HTMLElement>("[data-sticker]");
    const s = el?.dataset.id ? this.machine.stickers.find((x) => x.id === el.dataset.id) : undefined;
    if (s?.stacked && s.id !== this.stackTop) this.holdPeek(s.id);
  };

  /**
   * Persist the editor's contents. The editor is the note's Markdown source, so
   * what it holds is exactly what to store.
   */
  private saveNoteBody(id: string, body: HTMLTextAreaElement): void {
    this.machine.updateNote(id, { text: body.value.replace(/\r\n?/g, "\n") });
    this.machine.touchGit(id);
  }

  private onBlur = (e: Event) => {
    const el = e.target as HTMLElement;
    if (el.tagName !== "TEXTAREA") return;
    const id = el.closest<HTMLElement>("[data-sticker]")?.dataset.id;
    if (id) this.saveNoteBody(id, el as HTMLTextAreaElement);
    this.machine.editSticker(null);
  };

  // Escape leaves the editor; Enter is a normal newline — the field is a real
  // textarea, so the saved value keeps every character of the Markdown source.
  private onKeyDown = (e: KeyboardEvent) => {
    const el = e.target as HTMLElement;
    if (el.tagName !== "TEXTAREA") return;
    if (e.key === "Escape") {
      e.preventDefault();
      el.blur();
    }
  };

  private syncEditing() {
    const id = this.machine?.editingId;
    for (const el of this.querySelectorAll<HTMLElement>("[data-sticker]")) {
      const sticker = this.machine.stickers.find((s) => s.id === el.dataset.id);
      if (!sticker) continue;
      const editing = el.dataset.id === id;
      const text = sticker.text ?? "";

      if (editing) {
        const editor = el.querySelector<HTMLTextAreaElement>("textarea[data-note-text]");
        if (!editor) continue;
        // Never rewrite the field under the caret: an auto-sync pull while the
        // user types would reset the cursor. The text is written back on blur.
        if (editor !== document.activeElement && editor.value !== text) editor.value = text;
        if (this.editingStarted !== el.dataset.id) {
          this.editingStarted = el.dataset.id ?? null;
          editor.focus();
          editor.setSelectionRange(text.length, text.length);
        }
      } else {
        const view = el.querySelector<HTMLElement>("[data-note-rendered]");
        if (!view) continue;
        if (this.editingStarted === el.dataset.id) this.editingStarted = null;
        // Idle notes render their Markdown through the shared view, so a note
        // and the file viewer draw the same source identically.
        applyMarkdown(view, text);
      }
    }
  }

  private noteStyle(s: Sticker) {
    const w = s.w ?? NOTE_DEFAULT_W;
    const h = s.h ?? NOTE_DEFAULT_H;
    // The card on top of the pile is already in full view, so it never slides.
    const peek = s.stacked && s.id !== this.stackTop && (this.heldPeek === s.id || this.hoverPeek === s.id);
    return [
      `left:${s.x * 100}%`,
      `top:${s.y * 100}%`,
      `width:${w}px`,
      `height:${h}px`,
      // A peeked card keeps its z-index: raising it would lift it over its
      // neighbours and read as the whole pile shuffling.
      `z-index:${s.z ?? 0}`,
      `--note-bg:${swatch(s.color ?? "paper")}`,
      `--note-ink:${inkSwatch(s.ink ?? "ink")}`,
      // A fixed slide for every card, so nothing around it moves.
      peek ? `--peek-x:${-PEEK_SHIFT}px` : "",
    ].filter(Boolean).join(";");
  }

  render() {
    const m = this.machine;
    if (!m) return nothing;

    // Two stacked layers: notes on the desk sit behind the windows. The desk
    // (#desktop) is z-1, so z-0 puts these under it (but over the z-0 wallpaper,
    // which comes earlier in the DOM). Notes marked on-top float above the
    // windows at z-[70], still under the dock. Archived notes are not drawn.
    const behind = m.deskNotes.filter((s) => !s.onTop);
    const front = m.deskNotes.filter((s) => s.onTop);

    // The card drawn on top of the pile is fully visible as it is. Set before
    // the notes render so noteStyle can leave it alone.
    this.stackTop = m.deskNotes.reduce<{ id: string; z: number } | null>(
      (top, s) => (s.stacked && (!top || (s.z ?? 0) > top.z) ? { id: s.id, z: s.z ?? 0 } : top),
      null,
    )?.id ?? null;

    return html`
      <div class="pointer-events-none absolute inset-x-0 top-0 z-0 overflow-clip"
        style="height:calc(100% - var(--k-dock-h))" aria-hidden="false">
        ${behind.map((s) => this.renderNote(s))}
      </div>
      <div class="pointer-events-none absolute inset-0 z-[70] overflow-clip"
        style="height:calc(100% - var(--k-dock-h))" aria-hidden="false">
        ${front.map((s) => this.renderNote(s))}
      </div>
      ${this.renderDeskMenu()}
      ${this.renderNoteMenu()}
    `;
  }

  /** The bare-desk context menu, grouped: create, arrange, notes sync. */
  private renderDeskMenu() {
    if (!this.deskMenu) return nothing;
    const { x, y } = this.deskMenu;
    const m = this.machine;
    const hasNotes = m.deskNotes.length > 0;
    const item = (id: string, icon: unknown, label: string, disabled = false) => html`
      <button type="button" role="menuitem" data-desk-menu-item=${id} ?disabled=${disabled}
        class="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] transition-colors duration-120 ${disabled ? "cursor-default text-subtle" : "text-ink hover:bg-raised"}">
        ${icon}<span>${label}</span>
      </button>
    `;
    const group = (title: string, items: unknown) => html`
      <div role="group" aria-label=${title}>
        <div class="px-3 pb-0.5 pt-1.5 text-[10px] font-medium uppercase tracking-wide text-subtle">${title}</div>
        ${items}
      </div>
    `;
    return html`
      <div role="menu" aria-label="Desktop" data-desk-menu
        class="pointer-events-auto fixed z-[320] min-w-[198px] overflow-hidden rounded-panel border border-line bg-surface py-1 shadow-popup"
        style=${`left:${x}px; top:${y}px`}>
        ${group("Create", item("new-note", stickerGlyph(), "New note"))}
        <div class="my-1 h-px bg-line" role="separator"></div>
        ${group("Arrange", html`
          ${item("arrange-grid", gridGlyph(), "Spread out in a grid", !hasNotes)}
        `)}
        <div class="my-1 h-px bg-line" role="separator"></div>
        ${group("Notes", html`
          ${item("notes-git", gitGlyph(), "Notes git settings…")}
          ${item("push-notes", stickerGlyph(), "Push all notes", m.gitBusy || !m.git.repoPath.trim())}
        `)}
      </div>
    `;
  }

  /** The per-note context menu: stack this note in the corner. */
  private renderNoteMenu() {
    if (!this.noteMenu) return nothing;
    const { x, y, id } = this.noteMenu;
    const note = this.machine.stickers.find((s) => s.id === id);
    const isStacked = !!note?.stacked;
    const item = (mid: string, icon: unknown, label: string, opts?: { danger?: boolean; disabled?: boolean }) => html`
      <button type="button" role="menuitem" data-note-menu-item=${mid} ?disabled=${!!opts?.disabled}
        class="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] ${opts?.disabled ? "cursor-default text-subtle" : `hover:bg-raised ${opts?.danger ? "text-[var(--k-negative)]" : "text-ink"}`}">
        ${icon}<span>${label}</span>
      </button>
    `;
    const gridItem = (mid: string, icon: unknown, label: string, opts?: { active?: boolean }) => html`
      <button type="button" role="menuitem" data-note-menu-item=${mid}
        aria-label=${label} title=${label}
        class="flex flex-col items-center justify-center gap-1 rounded-control px-1 py-1.5 text-center text-[10px] leading-tight transition-colors duration-120 ${opts?.active ? "bg-accent-soft text-ink" : "text-muted hover:bg-raised hover:text-ink"}">
        ${icon}<span class="whitespace-nowrap">${label}</span>
      </button>
    `;
    return html`
      <div role="menu" aria-label="Note" data-note-menu
        class="pointer-events-auto fixed z-[320] min-w-[216px] overflow-hidden rounded-panel border border-line bg-surface py-1 shadow-popup"
        style=${`left:${x}px; top:${y}px`}>
        <div role="group" aria-label="Note">
          <div class="px-3 pb-0.5 pt-1.5 text-[10px] font-medium uppercase tracking-wide text-subtle">Note</div>
          ${item("note-edit", docGlyph(), "Edit")}
        </div>
        <div class="my-1 h-px bg-line" role="separator"></div>
        <div role="group" aria-label="Arrange">
          <div class="px-3 pb-0.5 pt-1.5 text-[10px] font-medium uppercase tracking-wide text-subtle">Arrange</div>
          <div class="grid grid-cols-2 gap-1 px-2 py-1">
            ${gridItem("note-order-front", orderGlyph("front"), "Bring to front")}
            ${gridItem("note-order-forward", orderGlyph("forward"), "Bring forward")}
            ${gridItem("note-order-backward", orderGlyph("backward"), "Send backward")}
            ${gridItem("note-order-back", orderGlyph("back"), "Send to back")}
          </div>
          ${isStacked ? nothing : item("note-top", topGlyph(!!note?.onTop), note?.onTop ? "Cancel top" : "Bring to top")}
          ${isStacked
            ? item("note-unstack", stackGlyph(), "Stack out of corner")
            : item("note-stack", stackGlyph(), "Stack in corner")}
        </div>
        <div class="my-1 h-px bg-line" role="separator"></div>
        <div role="group" aria-label="Note actions">
          ${item("note-archive", archiveGlyph(), "Archive")}
          ${item("note-delete", trashGlyph(), "Delete", { danger: true })}
        </div>
      </div>
    `;
  }

  /** Run a note-menu entry. */
  private onNoteMenuClick = (e: Event) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-note-menu-item]");
    if (!btn) return;
    const mid = btn.dataset.noteMenuItem;
    const id = this.noteMenu?.id;
    this.noteMenu = null;
    this.requestUpdate();
    const m = this.machine;
    if (!m || !id) return;
    switch (mid) {
      case "note-edit": m.editSticker(id); break;
      case "note-top": m.toggleOnTop(id); break;
      case "note-order-front": m.reorderSticker(id, "front"); break;
      case "note-order-forward": m.reorderSticker(id, "forward"); break;
      case "note-order-backward": m.reorderSticker(id, "backward"); break;
      case "note-order-back": m.reorderSticker(id, "back"); break;
      case "note-stack": m.stackNoteCorner(id); break;
      case "note-unstack": m.unstackNoteCorner(id); break;
      case "note-archive": m.archiveSticker(id); break;
      case "note-delete": m.removeSticker(id); break;
    }
  };

  /** Toolbar buttons: top (hidden when stacked), pin, archive, delete. */
  private renderNoteToolbar(s: Sticker, editing: boolean) {
    const locked = !!s.pinned;
    const disabled = "disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-black/40";
    return html`
      <div class="ml-auto flex shrink-0 items-center gap-0.5 transition-opacity duration-120 ${editing ? "opacity-100" : "opacity-0 group-hover:opacity-100"}">
        ${s.stacked ? nothing : html`
          <button type="button" data-top=${s.id} ?disabled=${locked}
            aria-label=${s.onTop ? "Lower note behind windows" : "Bring note above windows"}
            title=${locked ? "Pinned" : s.onTop ? "Cancel top" : "Bring to top"}
            class="flex h-4 w-4 items-center justify-center rounded-chip ${s.onTop ? "text-black/70" : "text-black/40"} hover:bg-black/10 hover:text-black/80 ${disabled}">
            ${topGlyph(!!s.onTop)}
          </button>
        `}
        <button type="button" data-pin=${s.id}
          aria-label=${s.pinned ? "Unpin note" : "Pin note"} title=${s.pinned ? "Unpin" : "Pin in place"}
          class="flex h-4 w-4 items-center justify-center rounded-chip ${s.pinned ? "text-black/70" : "text-black/40"} hover:bg-black/10 hover:text-black/80">
          ${pinGlyph(s.pinned ? "solid" : "line")}
        </button>
        <button type="button" data-archive=${s.id} ?disabled=${locked}
          aria-label="Archive note" title=${locked ? "Pinned" : "Archive — take off the desk"}
          class="flex h-4 w-4 items-center justify-center rounded-chip text-black/40 hover:bg-black/10 hover:text-black/80 ${disabled}">
          ${archiveGlyph()}
        </button>
        ${this.confirmingDelete === s.id ? html`
          <button type="button" data-delete=${s.id} aria-label="Confirm delete" title="Click again to delete"
            class="flex h-4 w-4 items-center justify-center rounded-chip bg-[oklch(0.6_0.21_22)] text-white hover:brightness-110">
            ${trashGlyph()}
          </button>
        ` : html`
          <button type="button" data-delete=${s.id} ?disabled=${locked}
            aria-label="Delete note" title=${locked ? "Pinned" : "Delete"}
            class="flex h-4 w-4 items-center justify-center rounded-chip text-black/40 hover:bg-black/10 hover:text-black/80 ${disabled}">
            ${trashGlyph()}
          </button>
        `}
      </div>
    `;
  }

  /** Footer: color picker when editing, filename when idle. */
  private renderNoteFooter(s: Sticker, editing: boolean) {
    if (editing) return html`
      <div class="flex shrink-0 flex-wrap items-center gap-0.5 pt-1.5">
        ${NOTE_COLORS.map((c) => html`
          <button type="button" data-note-color=${c.id} data-sticker-id=${s.id}
            aria-label=${`Paper ${c.label}`} title=${c.label}
            class="h-2.5 w-2.5 rounded-full border ${ (s.color ?? "paper") === c.id ? "border-black/60 ring-1 ring-black/30" : "border-black/15" }"
            style=${`background:${swatch(c.id)}`}></button>
        `)}
        <span class="mx-0.5 h-2.5 w-px shrink-0 bg-black/15" aria-hidden="true"></span>
        ${NOTE_INKS.map((c) => html`
          <button type="button" data-note-ink=${c.id} data-sticker-id=${s.id}
            aria-label=${`Ink ${c.label}`} title=${c.label}
            class="h-2.5 w-2.5 rounded-full border ${ (s.ink ?? "ink") === c.id ? "border-black/60 ring-1 ring-black/30" : "border-black/15" }"
            style=${`background:${inkSwatch(c.id)}`}></button>
        `)}
      </div>
    `;
    return html`
      <div data-note-filename title="Click to select, drag to pick characters"
        class="absolute bottom-1 left-3.5 max-w-[calc(100%-2.5rem)] select-text truncate font-mono text-[9px] text-black/35 opacity-0 transition-opacity duration-120 group-hover:opacity-100 group-focus-within:opacity-100">
        ${noteFilename(s.id)}
      </div>
    `;
  }

  private renderNote(s: Sticker) {
    const editing = this.machine.editingId === s.id;
    const peeked = s.stacked && (this.heldPeek === s.id || this.hoverPeek === s.id);
    return html`
      <div data-sticker data-id=${s.id} ?data-pinned=${s.pinned} ?data-on-top=${s.onTop}
        class="group pointer-events-auto absolute ${s.stacked ? "note-stacked" : ""}"
        ?data-peek=${peeked}
        title=${s.stacked && !peeked ? "Click to read this note" : ""}
        style=${this.noteStyle(s)}>
        <div class="note-glass flex h-full w-full flex-col overflow-hidden px-3.5 pb-3.5 pt-2.5"
          style=${`--note-bg:${swatch(s.color ?? "paper")}; color:var(--note-ink)`}>
          <div class="mb-1.5 flex shrink-0 items-center gap-1">
            <span class="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wide text-black/35">
              ${s.pinned ? pinGlyph("solid") : nothing}
            </span>
            ${this.renderNoteToolbar(s, editing)}
          </div>
          ${editing ? html`
            <textarea data-note-text spellcheck="false" aria-label="Note text"
              class="md-editor min-h-0 w-full flex-1 resize-none overflow-auto whitespace-pre-wrap break-words bg-transparent font-mono text-[12px] leading-relaxed text-inherit outline-none"></textarea>
          ` : html`
            <div data-note-rendered
              class="md-body min-h-0 flex-1 overflow-auto break-words pb-[14px] text-[13px] leading-relaxed outline-none ${s.pinned ? "cursor-default" : "cursor-grab"}"></div>
          `}
          ${this.renderNoteFooter(s, editing)}
          <span data-resize aria-label="Resize note" title=${s.pinned ? "Pinned" : "Resize"}
            class="absolute bottom-0 right-0 h-4 w-4 transition-opacity duration-120 ${s.pinned ? "cursor-not-allowed opacity-30" : "cursor-nwse-resize opacity-0 group-hover:opacity-100"}">
            <svg viewBox="0 0 16 16" class="h-4 w-4 text-black/25" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M5 13L13 5M9 13l4-4" /></svg>
          </span>
        </div>
      </div>
    `;
  }
}

if (!customElements.get("liteos-stickers")) customElements.define("liteos-stickers", LiteOSStickers);

declare global {
  interface HTMLElementTagNameMap {
    "liteos-stickers": LiteOSStickers;
  }
}
