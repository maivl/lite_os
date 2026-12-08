/// <reference types="vite/client" />

interface ImportMetaEnv {
  /**
   * The Wisp server(s) this deployment may use, comma separated.
   * A Wisp endpoint only serves the origins it allows, so a deployment needs
   * its own: the public unkernel server accepts unkernel.dev and localhost
   * only and refuses everything else.
   */
  readonly VITE_WISP_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
