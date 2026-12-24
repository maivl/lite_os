/**
 * Register the offline worker and keep it current. Build-only: in dev the
 * worker would cache Vite's module graph and serve stale modules, so it stays
 * off there.
 */

const READY_TIMEOUT = 20000;
const CONFIRM_TIMEOUT = 1500;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([
    p.catch(() => null),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), ms)),
  ]);
}

/** Keep a long-lived tab current: check for a deploy on the user's triggers. */
function watchUpdates(registration: ServiceWorkerRegistration): void {
  const check = () => {
    registration.update().catch(() => {});
  };
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") check();
  });
  setInterval(check, 60 * 60 * 1000);
}

/** Ask the worker whether it can already serve the image; never blocks boot. */
async function confirmImage(registration: ServiceWorkerRegistration | null): Promise<void> {
  const target =
    navigator.serviceWorker.controller ??
    registration?.active ??
    (await navigator.serviceWorker.ready).active;
  if (!target) return;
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
    target.postMessage({ type: "liteos-ready" });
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

  const registrationP = withTimeout(
    navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }),
    5000,
  );

  // Already controlled by a worker from a previous visit: it is serving the
  // cached image, so boot can start immediately; refresh the registration
  // behind the boot instead of awaiting it.
  if (navigator.serviceWorker.controller) {
    registrationP.then((r) => { if (r) watchUpdates(r); }).catch(() => {});
    return;
  }

  const registration = await registrationP;
  if (registration) watchUpdates(registration);
  await withTimeout(navigator.serviceWorker.ready, READY_TIMEOUT);
  await confirmImage(registration);
}
