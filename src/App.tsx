import { onCleanup, onMount } from "solid-js";
import { Machine } from "./machine";
import { registerOffline } from "./offline";
import { installContextMenuGuard } from "./context-menu";
import "./lion-setup";
import "./components/liteos-terminal";
import "./components/liteos-stickers";
import "./components/liteos-dock";
import "./components/liteos-settings";
import "./components/liteos-note-git";
import "./components/liteos-files";
import "./components/liteos-viewer";
import "./components/liteos-boot";
import { DeskWallpaper } from "./components/desk-wallpaper";

/**
 * The app shell. It owns one Machine for the page's lifetime and hands it to
 * the custom elements, which draw everything and subscribe to the machine
 * themselves: the window and its terminals, the dock, the network panel, the
 * boot overlay. Nothing here renders conditionally, so no state needs to be
 * mirrored into Solid signals — anything that draws belongs in src/components.
 */
export function App() {
  const machine = new Machine();

  onMount(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const syncTheme = () => {
      machine.setTheme(mq.matches ? "dark" : "light");
      document.documentElement.dataset.theme = machine.theme;
    };
    const onMachine = () => {
      document.documentElement.dataset.theme = machine.theme;
    };

    syncTheme();
    mq.addEventListener("change", syncTheme);
    machine.addEventListener("change", onMachine);
    const unguardContextMenu = installContextMenuGuard();
    // Boot once the offline worker can serve the distro image from its cache:
    // the kernel reads it with Range requests. Install now blocks only on the
    // shell + image (not the whole precache), so this wait is short.
    void registerOffline().finally(() => machine.start());

    onCleanup(() => {
      mq.removeEventListener("change", syncTheme);
      machine.removeEventListener("change", onMachine);
      unguardContextMenu();
      machine.dispose();
    });
  });

  return (
    <div id="app" class="text-ink">
      <DeskWallpaper />
      <div id="desktop">
        <liteos-terminal machine={machine}></liteos-terminal>
        <liteos-files machine={machine}></liteos-files>
        <liteos-viewer machine={machine}></liteos-viewer>
      </div>
      <liteos-stickers machine={machine}></liteos-stickers>
      <liteos-dock machine={machine}></liteos-dock>
      <liteos-settings machine={machine}></liteos-settings>
      <liteos-note-git machine={machine}></liteos-note-git>
      <liteos-boot machine={machine}></liteos-boot>
    </div>
  );
}
