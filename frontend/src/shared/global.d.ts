import type { PandaBridge } from "./bridge";

declare global {
  interface Window {
    /** Compatibility bridge installed by installBridge(); read-only capabilities only. */
    panda?: PandaBridge;
  }
}

export {};