/*
 * The calendar's icons: the paths of the reference calendar's icon set, so
 * the panel matches it without borrowing the chart toolbar's icons (which
 * mean other things there: a gear is chart settings, a caret is a menu).
 */
const ICONS = {
  cal: {
    p: '<path fill="currentColor" d="M10 5h8V3h1v2h.5A3.5 3.5 0 0 1 23 8.5v11a3.5 3.5 0 0 1-3.5 3.5h-11A3.5 3.5 0 0 1 5 19.5v-11A3.5 3.5 0 0 1 8.5 5H9V3h1v2Zm12 5V8.5A2.5 2.5 0 0 0 19.5 6h-11A2.5 2.5 0 0 0 6 8.5V10h16ZM6 11v8.5A2.5 2.5 0 0 0 8.5 22h11a2.5 2.5 0 0 0 2.5-2.5V11H6Z"/>',
  },
  left: { p: '<path fill="currentColor" d="M17.7 8l-6 6 6 6-.7.7-6.7-6.7L17 7.3l.7.7z"/>' },
  right: { p: '<path fill="currentColor" d="m11 7.3 6.7 6.7-6.7 6.7-.7-.7 6-6-6-6 .7-.7Z"/>' },
  crown: { p: '<path fill="currentColor" d="M23 16H5V9.5L9 12l5-5 5 5 4-2.5V16ZM5 21v-3h18v3H5Z"/>' },
  g20: {
    p: '<path fill="currentColor" d="M11.88 4.23a10.04 10.04 0 0 1 4.24 0h-.02c.4.75.76 1.69 1.05 2.77h1.04c-.23-.9-.5-1.7-.81-2.42A10 10 0 0 1 21.14 7h1.35A10.98 10.98 0 0 0 5.5 7h1.35a10 10 0 0 1 3.76-2.42c-.3.72-.58 1.53-.8 2.42h1.03c.29-1.08.65-2.02 1.05-2.76l-.02-.01ZM11.9 23.76c-.4-.74-.76-1.68-1.05-2.76H9.8c.23.9.5 1.7.81 2.42A10 10 0 0 1 6.86 21H5.5a10.98 10.98 0 0 0 16.98 0h-1.35a10 10 0 0 1-3.76 2.42c.3-.72.58-1.53.8-2.42h-1.03c-.29 1.08-.65 2.02-1.05 2.76l.02.01a10.04 10.04 0 0 1-4.24 0h.02ZM11 17.61c-.86.94-2.35 1.39-3.82 1.39-3 0-5.18-2.18-5.18-5 0-2.8 2.13-5 5.02-5 1.56 0 2.82.53 3.71 1.46l-1.08 1.13a3.55 3.55 0 0 0-2.63-1.05A3.37 3.37 0 0 0 3.59 14c0 1.96 1.4 3.46 3.58 3.46.86 0 1.75-.18 2.3-.63v-2.15H7.05v-1.5H11v4.43ZM18 19v-1.5h-4.15c.18-.69.84-1.18 1.5-1.68l.56-.42c1.32-1.04 2-1.88 2-3.45C17.91 10 16.58 9 15.06 9 13.34 9 12 10.27 12 12.17h1.42c.01-1.04.72-1.67 1.63-1.67.9 0 1.44.62 1.44 1.5 0 .99-.58 1.54-1.52 2.28l-.52.4c-1.2.93-2.45 1.89-2.45 3.77V19h6ZM22.5 19c2.05 0 3.5-1.54 3.5-3.73v-2.54C26 10.54 24.55 9 22.5 9S19 10.54 19 12.73v2.54c0 2.19 1.45 3.73 3.5 3.73Zm0-1.48c-1.18 0-2-.83-2-2.25v-2.54c0-1.4.82-2.25 2-2.25 1.18 0 2 .84 2 2.25v2.54c0 1.42-.82 2.25-2 2.25Z"/>',
  },
  clock: {
    p: '<path fill="currentColor" d="M14 8v7h-4v1h5V8h-1Z"/><path fill="currentColor" fill-rule="evenodd" d="M25 14a11 11 0 1 1-22 0 11 11 0 0 1 22 0Zm-1 0a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z"/>',
  },
  chev: { vb: "0 0 18 18", p: '<path fill="currentColor" d="M3.92 7.83 9 12.29l5.08-4.46-1-1.13L9 10.29l-4.09-3.6-.99 1.14Z"/>' },
  up: { p: '<path fill="currentColor" d="M13.47 10.47c.3-.3.77-.3 1.06 0L21.06 17 20 18.06l-6-6-6 6L6.94 17l6.53-6.53z"/>' },
  list: {
    p: '<path fill="currentColor" d="M7.5 9a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3ZM22 7H12v1h10V7ZM7.5 15a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3ZM22 13H12v1h10v-1ZM9 19.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Zm3-.5h10v1H12v-1Z"/>',
  },
  barsOutline: {
    p: '<path fill="currentColor" fill-rule="evenodd" d="M16 7a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1h4v-3a1 1 0 0 1 1-1h4V7Zm-4 4v10h4V11h-4Zm-1 4H7v6h4v-6Zm10 6h-4V7h4v14Z"/>',
  },
  bars: {
    vb: "0 0 18 18",
    p: '<path d="M4 9h1a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1Z"/><path d="M9 6H8a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h1a1 1 0 0 0 1-1V7a1 1 0 0 0-1-1Z"/><path d="M13 3h-1c-.55 0-1 .41-1 .92v10.16c0 .5.45.92 1 .92h1c.55 0 1-.41 1-.92V3.92c0-.5-.45-.92-1-.92Z"/>',
  },
  barsFill: {
    vb: "0 0 18 18",
    p: '<path fill="currentColor" d="M4 9h1a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1Z"/><path fill="currentColor" d="M9 6H8a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h1a1 1 0 0 0 1-1V7a1 1 0 0 0-1-1Z"/><path fill="currentColor" d="M13 3h-1c-.55 0-1 .41-1 .92v10.16c0 .5.45.92 1 .92h1c.55 0 1-.41 1-.92V3.92c0-.5-.45-.92-1-.92Z"/>',
  },
  noev: {
    vb: "0 0 18 18",
    p: '<path fill="currentColor" d="M11.5459 7.30273L9.84863 9L11.5459 10.6973L10.6973 11.5459L9 9.84863L7.30273 11.5459L6.4541 10.6973L8.15137 9L6.4541 7.30273L7.30273 6.4541L9 8.15137L10.6973 6.4541L11.5459 7.30273Z"/><path fill="currentColor" fill-rule="evenodd" clip-rule="evenodd" d="M9 3C12.3137 3 15 5.68629 15 9C15 10.4768 14.4649 11.8277 13.5801 12.873L15.3535 14.6465L14.6465 15.3535L12.873 13.5801C11.8277 14.4649 10.4768 15 9 15C5.68629 15 3 12.3137 3 9C3 5.68629 5.68629 3 9 3ZM9 4C6.23858 4 4 6.23858 4 9C4 11.7614 6.23858 14 9 14C11.7614 14 14 11.7614 14 9C14 6.23858 11.7614 4 9 4Z"/>',
  },
  close: {
    p: '<path fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" d="M8.5 8.5l11 11M19.5 8.5l-11 11"/>',
  },
  search: {
    p: '<g fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><circle cx="12.5" cy="12.5" r="6.5"/><path d="M17.5 17.5L22 22"/></g>',
  },
  check: {
    p: '<path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M8 14.5l4 4 8-9"/>',
  },
  globe: {
    p: '<g fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><circle cx="14" cy="14" r="9.5"/><ellipse cx="14" cy="14" rx="4.2" ry="9.5"/><path d="M4.5 14h19M5.6 9.5h16.8M5.6 18.5h16.8"/></g>',
  },
  doc: {
    vb: "0 0 18 18",
    p: '<path fill="currentColor" d="M15 6v10H3V2h8zM4 15h10V7h-4V3H4zm8-2H6v-1h6zm0-3H6V9h6zM8 7H6V6h2zm3-1h2.586L11 3.414z"/>',
  },
  pre: {
    vb: "0 0 18 18",
    p: '<path fill="currentColor" d="M8.999 6.756a3.866 3.866 0 0 1 3.577 5.336A7.74 7.74 0 0 0 9 11.222c-1.29 0-2.507.314-3.578.87A3.867 3.867 0 0 1 9 6.756m-4.987 1.79-.37 1.38-2.298-.615.369-1.38zm12.641.764-2.297.616-.37-1.38 2.298-.615zm-9.27-3.841L6.09 6.07 5.084 3.915l1.294-.603zm5.532-1.554L11.91 6.071l-1.294-.603 1.006-2.156z"/>',
  },
  post: {
    vb: "0 0 18 18",
    p: '<path fill="currentColor" d="M9 4c1.399 0 2.663.575 3.57 1.501L12.5 5.5a3.5 3.5 0 1 0 0 7l.07-.002A5 5 0 1 1 9 4"/>',
  },
} as const;

export type CalIconName = keyof typeof ICONS;

export function CalIcon(props: { name: CalIconName; size?: number; class?: string }) {
  const d = ICONS[props.name];
  const vb = "vb" in d ? d.vb : "0 0 28 28";
  return <svg class={props.class} viewBox={vb} width={props.size ?? 28} height={props.size ?? 28} aria-hidden="true" innerHTML={d.p} />;
}
