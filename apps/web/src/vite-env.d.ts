/// <reference types="vite/client" />

declare module "virtual:optional-data" {
  /** Optional data files present at build time, from the plugin in vite.config.ts. */
  const value: { readonly holdings: readonly string[]; readonly transcript: boolean };
  export default value;
}
