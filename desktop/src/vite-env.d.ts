/// <reference types="vite/client" />

declare module "virtual:comet-version" {
  export const APP_VERSION: string;
  /** When this program was built, in milliseconds: two builds can have the same number. */
  export const BUILT: number;
}
