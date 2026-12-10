/**
 * Register the offline worker and keep it current. Build-only: in dev the
 * worker would cache Vite's module graph and serve stale modules, so it stays
 * off there.
 */

const READY_TIMEOUT = 20000;
const CONFIRM_TIMEOUT = 5000;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([p, new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))]);
}

/** Ask the worker whether it can already serve the image; never blocks boot. */
function confirmImage(): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(finish, CONFIRM_TIMEOUT);
    function finish() {
      clearTimeout(timer);
      navigator.serviceWorker.removeEventListener("message", onMsg);
      resolve();
    }
    function onMsg(event: MessageEvent) {
      if (event.data?.type === "liteos-ready") finish();
    }
    navigator.serviceWorker.addEventListener("message", onMsg);
    navigator.serviceWorker.controller?.postMessage({ type: "liteos-ready" });
  });
}

/**
 * Register the worker and give it a moment to finish installing its cache.
 * Resolving is not a precondition for booting: every wait here is bounded, so a
 * slow network or an unsupported browser still starts the kernel on time (it
 * just fetches the image over the network the way it would with no worker).
 */
export async function registerOffline(): Promise<void> {
  if (!("serviceWorker" in navigator) || !import.meta.env.PROD) return;

  const registration = await withTimeout(
    navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }),
    5000,
  );
  if (registration) {
    // A page left open for days should still pick up a deploy. Check on the
    // same triggers a user would: coming back to the tab, and a slow tick.
    const check = () => {
      registration.update().catch(() => {});
    };
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") check();
    });
    setInterval(check, 60 * 60 * 1000);
  }

  await withTimeout(navigator.serviceWorker.ready, READY_TIMEOUT);
  await confirmImage();
}
