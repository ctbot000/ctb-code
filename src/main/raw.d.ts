// A file's text, as Vite gives it.
declare module '*?raw' {
  const text: string
  export default text
}

// A script for a page, with all that it imports (vite.page-script.ts).
declare module '*?page' {
  const text: string
  export default text
}
