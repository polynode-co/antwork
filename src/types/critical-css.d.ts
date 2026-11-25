/** `globals.css` compiled for the public pages, as a string. See scripts/critical-css/loader.cjs. */
declare module '*.css?critical' {
  const css: string
  export default css
}
