// Whether this build carries the debug menu: true on the dev server and in a build made with
// VITE_DEBUG=1 (the e2e build), false in a plain `vp build`. A literal written in at build time
// (vite.config.ts `define`), so the debug code drops out of a plain build in every module.
declare const __DEBUG__: boolean;
