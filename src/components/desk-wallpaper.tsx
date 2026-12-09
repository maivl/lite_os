import { onCleanup, onMount } from "solid-js";
import { drawInterference } from "../desk-interference";

/**
 * The desk wallpaper: the colour blooms from theme.css plus a double-slit
 * interference pattern painted on a canvas above them. The canvas is only
 * redrawn on resize and theme change, so an idle desk costs nothing.
 */
export function DeskWallpaper() {
  let canvas: HTMLCanvasElement | undefined;

  onMount(() => {
    if (!canvas) return;

    let raf = 0;
    const draw = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        if (!canvas) return;
        const theme = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
        drawInterference(canvas, theme);
      });
    };

    const ro = new ResizeObserver(draw);
    ro.observe(canvas);

    const mo = new MutationObserver(draw);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

    draw();

    onCleanup(() => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      mo.disconnect();
    });
  });

  return (
    <div class="kde-wallpaper">
      <canvas ref={canvas} class="kde-interference" aria-hidden="true"></canvas>
    </div>
  );
}
