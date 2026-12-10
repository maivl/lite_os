/**
 * Register the offline worker and keep it current. Build-only: in dev the
 * worker would cache Vite's module graph and serve stale modules, so it stays
 * off there.
 */
export function registerOffline(): void {
  if (!("serviceWorker" in navigator) || !import.meta.env.PROD) return;

  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("/sw.js", { updateViaCache: "none" })
      .then((reg) => {
        // A page left open for days should still pick up a deploy. Check on the
        // same triggers a user would: coming back to the tab, and a slow tick.
        const check = () => reg.update().catch(() => {});
        document.addEventListener("visibilitychange", () => {
          if (document.visibilityState === "visible") check();
        });
        setInterval(check, 60 * 60 * 1000);
      })
      .catch(() => {
        // No offline cache; the site simply keeps needing the network.
      });
  });
}
