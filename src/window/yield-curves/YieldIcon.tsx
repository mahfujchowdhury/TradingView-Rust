/*
 * The Yield Curves panel's icons, taken from the reference design, so the
 * settings, share and table buttons read the same instead of borrowing the
 * chart's toolbar icons (a camera for share, a panel arrow for collapse).
 */
const ICONS = {
  settings:
    '<path fill="currentColor" fill-rule="evenodd" d="M18 14a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm-1 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z"/><path fill="currentColor" fill-rule="evenodd" d="M8.5 5h11l5 9-5 9h-11l-5-9 5-9Zm-3.86 9L9.1 6h9.82l4.45 8-4.45 8H9.1l-4.45-8Z"/>',
  share:
    '<path fill="currentColor" fill-rule="evenodd" d="M21 8.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zm1 0a3.5 3.5 0 0 1-6.21 2.21l-4.06 2.44a3.49 3.49 0 0 1 0 2.7l4.06 2.44a3.5 3.5 0 1 1-.52.86l-4.06-2.44a3.5 3.5 0 1 1 0-4.42l4.06-2.44A3.49 3.49 0 0 1 18.5 5 3.5 3.5 0 0 1 22 8.5zm-1 12a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM8.5 17a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z"/>',
  dn: '<path fill="currentColor" d="M20.354 11.354 14 17.707l-6.354-6.353.708-.707L14 16.293l5.647-5.646z"/>',
  up: '<path fill="currentColor" d="M7.646 16.646 14 10.293l6.354 6.353-.708.707L14 11.707l-5.646 5.646z"/>',
  mx: '<path fill="currentColor" d="M7 15v6h6v1H6v-7zm15-9v7h-1V7h-6V6z"/>',
  mn: '<path fill="currentColor" d="M13 22h-1v-5H7v-1h6zM15 6h1v5h5v1h-6z"/>',
  add: '<path fill="currentColor" d="M13.9 14.1V22h1.2v-7.9H23v-1.2h-7.9V5h-1.2v7.9H6v1.2h7.9Z"/>',
  car: '<path fill="currentColor" d="m4.67 7.38.66-.76L9 9.84l3.67-3.22.66.76L9 11.16 4.67 7.38Z"/>',
  cp: '<path fill="currentColor" d="M6.5 2C5.67157 2 5 2.67157 5 3.5V11.5C5 12.3284 5.67157 13 6.5 13H14.5C15.3284 13 16 12.3284 16 11.5V3.5C16 2.67157 15.3284 2 14.5 2H6.5ZM6 3.5C6 3.22386 6.22386 3 6.5 3H14.5C14.7761 3 15 3.22386 15 3.5V11.5C15 11.7761 14.7761 12 14.5 12H6.5C6.22386 12 6 11.7761 6 11.5V3.5ZM3 6.5C3 6.22386 3.22386 6 3.5 6H4V5H3.5C2.67157 5 2 5.67157 2 6.5V14.5C2 15.3284 2.67157 16 3.5 16H11.5C12.3284 16 13 15.3284 13 14.5V14H12V14.5C12 14.7761 11.7761 15 11.5 15H3.5C3.22386 15 3 14.7761 3 14.5V6.5Z"/>',
  rm: '<path fill="currentColor" d="M12 4h3v1h-1.04l-.88 9.64a1.5 1.5 0 0 1-1.5 1.36H6.42a1.5 1.5 0 0 1-1.5-1.36L4.05 5H3V4h3v-.5C6 2.67 6.67 2 7.5 2h3c.83 0 1.5.67 1.5 1.5V4ZM7.5 3a.5.5 0 0 0-.5.5V4h4v-.5a.5.5 0 0 0-.5-.5h-3ZM5.05 5l.87 9.55a.5.5 0 0 0 .5.45h5.17a.5.5 0 0 0 .5-.45L12.94 5h-7.9Z"/>',
  search:
    '<path fill="currentColor" d="M17.5 17.5l5 5-.7.7-5-5a8 8 0 1 1 .7-.7zM12 18a6 6 0 1 0 0-12 6 6 0 0 0 0 12z"/>',
  tenor: '<path stroke="currentColor" fill="none" d="M1 1v8M19 1v8M1 5h18M7 3v4M13 3v4"/>',
  linear: '<path stroke="currentColor" fill="none" d="M1 1v8M19 1v8M1 5h18M3 3v4M5 3v4"/>',
} as const;

export type YieldIconName = keyof typeof ICONS;

const VIEW_BOX: Partial<Record<YieldIconName, string>> = {
  car: "0 0 18 18",
  cp: "0 0 18 18",
  rm: "0 0 18 18",
  tenor: "0 0 20 10",
  linear: "0 0 20 10",
};

export function YieldIcon(props: { name: YieldIconName; size?: number; class?: string }) {
  const width = props.size ?? 28;
  const height = props.name === "tenor" || props.name === "linear" ? Math.round(width / 2) : width;
  return (
    <svg
      class={props.class}
      viewBox={VIEW_BOX[props.name] ?? "0 0 28 28"}
      width={width}
      height={height}
      aria-hidden="true"
      innerHTML={ICONS[props.name]}
    />
  );
}
