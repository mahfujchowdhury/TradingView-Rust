/*
 * The "Map extras" country list: the chosen group's countries at the slider's
 * month, highest value first; a row zooms the map to that country.
 */
import { For, Show, createSignal, onCleanup, onMount } from "solid-js";
import { CountryFlag } from "./parts";

export type ExtrasRow = { id: string; name: string; iso: string; value: number; color: string; flag?: string };

type Props = {
  groups: [name: string, ids: string[]][];
  group: string;
  rows: ExtrasRow[];
  selected: string | null;
  month: string;
  format: (v: number) => string;
  onGroup: (name: string) => void;
  onPick: (id: string) => void;
};

export function ExtrasList(props: Props) {
  const [open, setOpen] = createSignal(false);
  let root!: HTMLDivElement;
  const pickGroup = (name: string) => {
    props.onGroup(name);
    setOpen(false);
    if (root) root.scrollTop = 0;
  };
  onMount(() => {
    const onDoc = (e: MouseEvent) => {
      if (!(e.target as HTMLElement | null)?.closest(".eg")) setOpen(false);
    };
    document.addEventListener("click", onDoc);
    onCleanup(() => document.removeEventListener("click", onDoc));
  });
  return (
    <div id="ex" ref={root}>
      <div class="eh">
        <div class="eg">
          <button class="gb" type="button" aria-haspopup="menu" aria-expanded={open()} onClick={() => setOpen(!open())}>
            <span data-no-translate>{props.group}</span>
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 18 18" fill="currentColor" aria-hidden="true">
              <path d="M3.92 7.83 9 12.29l5.08-4.46-1-1.13L9 10.29l-4.09-3.6-.99 1.14Z" />
            </svg>
          </button>
          <Show when={open()}>
            <div class="gd" role="menu">
              <For each={props.groups}>
                {([name, ids]) => (
                  <div class={"gi" + (name === props.group ? " on" : "")} role="menuitem" onClick={() => pickGroup(name)}>
                    <span data-no-translate>{name}</span>
                    <em>{ids.length}</em>
                  </div>
                )}
              </For>
            </div>
          </Show>
        </div>
        <div class="gc">
          <span>Country</span>
          <span>Value / Observation</span>
        </div>
      </div>
      <For each={props.rows}>
        {(row) => (
          <div class={"er" + (row.id === props.selected ? " on" : "")} onClick={() => props.onPick(row.id)}>
            <Show when={row.flag} fallback={<span class="dot"><i style={{ background: row.color }} /></span>}>
              {(flag) => <CountryFlag code={flag()} class="fl" />}
            </Show>
            <div class="ec">
              <span class="en" data-no-translate>{row.name}</span>
              <span class="iso" data-no-translate>{row.iso}</span>
            </div>
            <div class="ev">
              <b class="ot-value">{props.format(row.value)}</b>
              <span class="ed ot-value">{props.month}</span>
            </div>
          </div>
        )}
      </For>
    </div>
  );
}
