/**
 * Terminal UI module — xterm.js based terminal
 *
 * Renders the guest's console output and sends keyboard input back.
 * Uses xterm.js for a full-featured terminal emulator in the browser.
 */

import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import "@xterm/xterm/css/xterm.css";

export interface TerminalHandlers {
  /** Called when the user types into the terminal — forward to unkernel vm.write() */
  onInput: (data: string) => void;
  /** Called when the terminal is ready */
  onReady?: () => void;
}

export class BrowserTerminal {
  private term: Terminal;
  private fitAddon: FitAddon;
  private container: HTMLElement;

  constructor(container: HTMLElement, handlers: TerminalHandlers) {
    this.container = container;
    this.term = new Terminal({
      fontFamily: "'Cascadia Code', 'Fira Code', 'JetBrains Mono', monospace",
      fontSize: 14,
      cursorBlink: true,
      scrollback: 10000,
      convertEol: false,
      theme: {
        background: "#0a0a0f",
        foreground: "#e0e0e8",
        cursor: "#e0e0e8",
        selectionBackground: "#264f78",
        black: "#1e1e2e",
        red: "#f38ba8",
        green: "#a6e3a1",
        yellow: "#f9e2af",
        blue: "#89b4fa",
        magenta: "#f5c2e7",
        cyan: "#94e2d5",
        white: "#cdd6f4",
        brightBlack: "#585b70",
        brightRed: "#f38ba8",
        brightGreen: "#a6e3a1",
        brightYellow: "#f9e2af",
        brightBlue: "#89b4fa",
        brightMagenta: "#f5c2e7",
        brightCyan: "#94e2d5",
        brightWhite: "#ffffff",
      },
    });

    this.fitAddon = new FitAddon();
    this.term.loadAddon(this.fitAddon);
    this.term.loadAddon(new WebLinksAddon());

    this.term.open(container);
    this.fitAddon.fit();

    // Forward user input to the unkernel guest
    this.term.onData((data) => {
      handlers.onInput(data);
    });

    // Handle resize
    const resizeObserver = new ResizeObserver(() => {
      this.fitAddon.fit();
    });
    resizeObserver.observe(container);

    handlers.onReady?.();
  }

  /** Write output from the guest to the terminal display */
  write(data: string | Uint8Array): void {
    if (data instanceof Uint8Array) {
      this.term.write(new TextDecoder().decode(data));
    } else {
      this.term.write(data);
    }
  }

  /** Clear the terminal */
  clear(): void {
    this.term.clear();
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
    this.term.dispose();
  }
}
