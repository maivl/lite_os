import { LitElement } from "lit";

/**
 * Base for the app's own custom elements.
 *
 * Components render into the light DOM (`createRenderRoot` returns the host),
 * so the Tailwind utilities and the --k-* tokens on :root apply exactly as they
 * do everywhere else. Shadow DOM would wall them off and the app would end up
 * with a second styling system it does not need.
 *
 * The host itself is `display: contents` (see theme.css): it contributes no
 * box, and the single root element in each template is laid out by its parent
 * — the same DOM the Solid version had.
 */
export class LiteElement extends LitElement {
  createRenderRoot() {
    return this;
  }
}
