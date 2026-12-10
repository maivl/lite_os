/**
 * Lion Web Components registration.
 * Importing these modules registers the custom elements via Lit's
 * @customElement decorator. Side-effect-only import.
 */
import "@lion/button/define";
import "@lion/dialog/define";
import "@lion/radio-group/define";
import "@lion/fieldset/define";

/**
 * TypeScript: declare Lion custom elements in SolidJS's JSX namespace
 * so the compiler recognises <lion-button>, <lion-dialog>, etc.
 */
declare module "solid-js" {
  namespace JSX {
    interface IntrinsicElements {
      "lion-button": HTMLAttributes<HTMLElement> & {
        variant?: "button" | "primary" | "secondary" | "outline" | "ghost" | string;
        disabled?: boolean;
        type?: "button" | "submit" | "reset";
        "click-from-field"?: boolean;
      };
      "lion-dialog": HTMLAttributes<HTMLElement> & {
        opened?: boolean;
        ".contentTemplate"?: unknown;
      };
      "lion-radio-group": HTMLAttributes<HTMLElement> & {
        name?: string;
        "model-value"?: string;
        label?: string;
      };
      "lion-radio": HTMLAttributes<HTMLElement> & {
        "choice-value"?: string;
        checked?: boolean;
        label?: string;
        name?: string;
      };
      "lion-fieldset": HTMLAttributes<HTMLElement> & {
        name?: string;
        label?: string;
      };
      "liteos-terminal": HTMLAttributes<HTMLElement> & {
        machine?: unknown;
      };
      "liteos-stickers": HTMLAttributes<HTMLElement> & {
        machine?: unknown;
      };
      "liteos-dock": HTMLAttributes<HTMLElement> & {
        machine?: unknown;
      };
      "liteos-settings": HTMLAttributes<HTMLElement> & {
        machine?: unknown;
      };
      "liteos-note-git": HTMLAttributes<HTMLElement> & {
        machine?: unknown;
      };
      "liteos-files": HTMLAttributes<HTMLElement> & {
        machine?: unknown;
      };
      "liteos-viewer": HTMLAttributes<HTMLElement> & {
        machine?: unknown;
      };
      "liteos-boot": HTMLAttributes<HTMLElement> & {
        machine?: unknown;
      };
    }
  }
}
