/**
 * Suppress the browser's native context menu across the desktop.
 *
 * The OS shell look-alike breaks the illusion when a right-click on the desk or
 * a window opens Chrome's "Save page as…". Components that own a menu already
 * preventDefault themselves; this covers every other spot (windows, panels,
 * empty chrome) in one place.
 *
 * Editable fields keep the native menu: copy/paste/spellcheck live there, and a
 * note or a rename box without a paste entry is worse than the inconsistency.
 */
const EDITABLE = "input, textarea, [contenteditable='true'], [contenteditable='']";

export function installContextMenuGuard(): () => void {
  const onContextMenu = (e: MouseEvent) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest?.(EDITABLE)) return;
    e.preventDefault();
  };
  // Capture: our components' own contextmenu handlers call preventDefault()
  // themselves and then open their menus, so suppressing here never blocks them.
  window.addEventListener("contextmenu", onContextMenu, true);
  return () => window.removeEventListener("contextmenu", onContextMenu, true);
}
