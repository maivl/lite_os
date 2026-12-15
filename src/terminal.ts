/**
 * Terminal UI module — wterm based terminal
 *
 * Renders the guest's console output and sends keyboard input back.
 * Uses wterm (WASM-core + WebGL renderer) for a full-featured terminal
 * emulator in the browser.
 */

import { WTerm } from "@wterm/dom";
import "@wterm/dom/css";
import type { TerminalThemeColors } from "@wterm/core";

export interface TerminalHandlers {
  /** Called when the user types into the terminal — forward to unkernel vm.write() */
  onInput: (data: string) => void;
  /** Called when the terminal is ready */
  onReady?: () => void;
}

/** Dark theme for the standalone BrowserTerminal (console mode). */
const consoleTheme: TerminalThemeColors = {
  foreground: 0xe0e0e8,
  background: 0x0a0a0f,
  cursor: 0xe0e0e8,
  palette: [
    0x1e1e2e, 0xf38ba8, 0xa6e3a1, 0xf9e2af,
    0x89b4fa, 0xf5c2e7, 0x94e2d5, 0xcdd6f4,
    0x585b70, 0xf38ba8, 0xa6e3a1, 0xf9e2af,
    0x89b4fa, 0xf5c2e7, 0x94e2d5, 0xffffff,
  ],
};

export class BrowserTerminal {
  private term: WTerm;
  private container: HTMLElement;
  private handlers: TerminalHandlers;

  constructor(container: HTMLElement, handlers: TerminalHandlers) {
    this.container = container;
    this.handlers = handlers;
    // Create wterm WITHOUT onData — see init() for why.
    this.term = new WTerm(container, {
      renderer: "webgl",
      autoResize: true,
      scrollbackLines: 10000,
      cursorBlink: true,
    });
  }

  /** Async init — loads WASM core, sets theme, connects input, signals ready.
   *
   * onData is connected AFTER init() because during init the WASM core may
   * produce bridge responses (device queries, theme reports) that wterm sends
   * through onData via _drainResponses().  If onData is connected to the VM
   * at that point, those responses go to the VM as "user input" and produce
   * garbage characters (e.g. a stray "W").  Leaving onData null during init
   * silently drops those responses.
   */
  async init(): Promise<void> {
    await this.term.init();
    this.term.setThemeColors(consoleTheme);
    try { this.term.fit(); } catch {}
    // Connect input forwarding now that init is done.
    this.term.onData = (data) => {
      this.handlers.onInput(data);
    };
    this.handlers.onReady?.();
  }

  /** Write output from the guest to the terminal display */
  write(data: string | Uint8Array): void {
    this.term.write(data);
  }

  /** Clear the terminal */
  clear(): void {
    this.term.write("\x1b[2J\x1b[3J\x1b[H");
  }

  /** Write a message with a prefix (for system messages) */
  writeSystem(message: string): void {
    this.term.write(`\r\n\x1b[36m[system]\x1b[0m ${message}\r\n`);
  }

  /** Write an error message */
  writeError(message: string): void {
    this.term.write(`\r\n\x1b[31m[error]\x1b[0m ${message}\r\n`);
  }

  /** Dispose the terminal */
  dispose(): void {
    this.term.destroy();
  }
}
