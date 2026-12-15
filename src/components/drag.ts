export interface DragRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface DragPoint {
  x: number;
  y: number;
}

export interface DragFrameContext {
  width: number;
  height: number;
  bounds: DragRect;
  moved: boolean;
}

export interface DragConstraint<T = unknown> {
  point: DragPoint;
  meta?: T;
}

export interface PointerSessionOptions {
  el: HTMLElement;
  event: PointerEvent;
  /** Attribute toggled while the gesture is live, e.g. `data-dragging`. */
  attribute?: string;
  preventDefault?: boolean;
  capture?: boolean;
  onFrame: (e: PointerEvent) => void;
  onEnd: () => void;
  onCancel?: () => void;
}

export interface PointerSessionHandle {
  readonly active: boolean;
  /** Finish now, flushing any pending rAF frame. */
  end(): void;
  /** Abort without running onEnd. */
  cancel(): void;
}

/**
 * Shared pointer gesture lifecycle: capture, rAF-throttled pointermove,
 * release detection (including lost pointerup and window blur), cleanup.
 */
export function beginPointerSession(options: PointerSessionOptions): PointerSessionHandle {
  const { el, event } = options;
  const attribute = options.attribute ?? "data-dragging";
  const pointerId = event.pointerId;
  let active = true;
  let frame = 0;
  let pending: PointerEvent | null = null;

  const removeListeners = () => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onUp);
    window.removeEventListener("blur", onUp);
  };

  const teardown = () => {
    if (frame) {
      cancelAnimationFrame(frame);
      frame = 0;
    }
    pending = null;
    removeListeners();
    try {
      el.releasePointerCapture?.(pointerId);
    } catch {
      // Capture may already be gone when focus moved away.
    }
    el.removeAttribute(attribute);
  };

  const finish = () => {
    if (!active) return;
    if (pending) {
      const ev = pending;
      pending = null;
      if (frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
      options.onFrame(ev);
    }
    active = false;
    teardown();
    options.onEnd();
  };

  const cancel = () => {
    if (!active) return;
    active = false;
    teardown();
    options.onCancel?.();
  };

  const onMove = (e: PointerEvent) => {
    if (!active) return;
    if ((e.buttons & 1) === 0) {
      finish();
      return;
    }
    pending = e;
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const ev = pending;
      pending = null;
      if (ev && active) options.onFrame(ev);
    });
  };

  const onUp = () => finish();

  if (options.preventDefault !== false) event.preventDefault();
  el.setAttribute(attribute, "");
  if (options.capture !== false) {
    try {
      el.setPointerCapture?.(pointerId);
    } catch {
      // Capture is an optimisation; window listeners still see the pointer.
    }
  }
  // The gesture stays alive even if the press never moved; hover-only
  // components need to know it is in progress. Release is detected from
  // pointerup/cancel, window blur, or a move with no button held.
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);
  window.addEventListener("blur", onUp);

  return {
    get active() {
      return active;
    },
    end: finish,
    cancel,
  };
}

export interface DragOptions<T = unknown> {
  el: HTMLElement;
  /** Area the element is allowed to move inside, in client coordinates. */
  bounds: DragRect;
  /** Element top-left relative to `bounds` when the gesture starts. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Pointer offset inside the element at pointerdown. */
  grabX: number;
  grabY: number;
  event: PointerEvent;
  /** Optional snap/constraint applied before clamping to the bounds. */
  constrain?: (point: DragPoint, ctx: DragFrameContext) => DragConstraint<T>;
  onMove?: (point: DragPoint, meta: T | undefined, ctx: DragFrameContext) => void;
  onEnd?: (point: DragPoint, moved: boolean, meta: T | undefined) => void;
  /** Called after cancel restores the original transform. */
  onCancel?: () => void;
  preventDefault?: boolean;
  capture?: boolean;
  attribute?: string;
}

export interface DragHandle {
  readonly active: boolean;
  end(): void;
  cancel(): void;
}

/**
 * One drag gesture: rAF-throttled pointermove, transform-only movement,
 * bounds clamping and release detection. left/top are never written while
 * moving; the caller commits them in `onEnd` after the transform is cleared.
 */
export function beginDrag<T = unknown>(options: DragOptions<T>): DragHandle {
  const { el, bounds, width, height, grabX, grabY, event } = options;
  const startX = options.x;
  const startY = options.y;
  const maxX = Math.max(0, bounds.width - width);
  const maxY = Math.max(0, bounds.height - height);
  const clamp = (n: number, max: number) => Math.min(Math.max(0, n), max);

  let moved = false;
  let lastPoint: DragPoint = { x: startX, y: startY };
  let lastMeta: T | undefined;

  const apply = (e: PointerEvent) => {
    const raw = { x: e.clientX - bounds.left - grabX, y: e.clientY - bounds.top - grabY };
    const ctx: DragFrameContext = { width, height, bounds, moved: true };
    let next = raw;
    let meta: T | undefined;
    if (options.constrain) {
      const constrained = options.constrain(raw, ctx);
      next = constrained.point;
      meta = constrained.meta;
    }
    const point = { x: clamp(next.x, maxX), y: clamp(next.y, maxY) };
    moved = true;
    lastPoint = point;
    lastMeta = meta;
    el.style.transform = `translate3d(${point.x - startX}px, ${point.y - startY}px, 0)`;
    options.onMove?.(point, meta, { width, height, bounds, moved });
  };

  el.style.transform = "";
  const session = beginPointerSession({
    el,
    event,
    attribute: options.attribute ?? "data-dragging",
    capture: options.capture,
    preventDefault: options.preventDefault,
    onFrame: apply,
    onEnd: () => {
      el.style.transform = "";
      options.onEnd?.(lastPoint, moved, lastMeta);
    },
    onCancel: () => {
      el.style.transform = "";
      options.onCancel?.();
    },
  });

  return {
    get active() {
      return session.active;
    },
    end: session.end,
    cancel: session.cancel,
  };
}
