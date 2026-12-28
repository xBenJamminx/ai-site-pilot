/** The compiled stylesheet, filled in at build time by tsup.config.ts */
declare module 'virtual:widget-styles' {
  const css: string;
  export default css;
}
