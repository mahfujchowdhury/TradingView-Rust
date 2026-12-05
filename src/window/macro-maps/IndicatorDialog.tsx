/*
 * The "Economy indicators" dialog: categories on the left, a search box and
 * the indicator list on the right, each with its favorite star.
 */
import { For, Show, createMemo, createSignal, onMount } from "solid-js";
import { Tooltip } from "../../components/Tooltip";
import type { MacroIndicator } from "../../data/macro-maps/indicators";
import { CAT } from "../../data/macro-maps/indicators";
import { isFavorite, toggleFavorite } from "../../data/macro-maps/settings";

type Props = {
  initialCategory: string;
  currentId: string;
  onPick: (id: string) => void;
  onClose: () => void;
};

export function IndicatorDialog(props: Props) {
  const initial = CAT.find((c) => c.name === props.initialCategory)?.name ?? CAT[0]?.name ?? "GDP";
  const [cat, setCat] = createSignal(initial);
  const [query, setQuery] = createSignal("");
  let input!: HTMLInputElement;

  const items = createMemo<MacroIndicator[]>(() => {
    const q = query().trim().toLowerCase();
    if (q) return CAT.flatMap((c) => c.items).filter((i) => i.name.toLowerCase().includes(q));
    return CAT.find((c) => c.name === cat())?.items ?? [];
  });

  onMount(() => input.focus());

  return (
    <div id="dlg" onClick={(e) => e.target === e.currentTarget && props.onClose()}>
      <div id="dbox" onClick={(e) => e.stopPropagation()}>
        <div class="dh">
          <h2>Economy indicators</h2>
          <button id="dx" type="button" aria-label="Close" title="Close" onClick={() => props.onClose()}>
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28" width="28" height="28" aria-hidden="true">
              <path fill="currentColor" fill-rule="evenodd" d="m21.354 7.354-.707-.708L14 13.293 7.354 6.646l-.708.708L13.293 14l-6.647 6.647.708.707L14 14.707l6.647 6.647q.352-.354.707-.707L14.707 14z" />
            </svg>
          </button>
        </div>
        <div class="ds">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28" width="28" height="28" fill="currentColor" aria-hidden="true">
            <path fill-rule="evenodd" d="M17.44 18.14a7.5 7.5 0 1 1 .7-.7L23 22.29l-.71.7zM19 12.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0" />
          </svg>
          <input
            id="dq"
            ref={input}
            placeholder="Search"
            autocomplete="off"
            value={query()}
            onInput={(e) => setQuery(e.currentTarget.value)}
          />
        </div>
        <div class="db">
          <div id="dcat">
            <For each={CAT}>
              {(c) => (
                <div
                  class={!query().trim() && c.name === cat() ? "on" : undefined}
                  onClick={() => {
                    setCat(c.name);
                    setQuery("");
                  }}
                >
                  <span data-no-translate>{c.name}</span>
                </div>
              )}
            </For>
          </div>
          <div id="dlist">
            <For each={items()}>
              {(item) => {
                const fav = () => isFavorite(item.id);
                return (
                  <div
                    class={"row" + (item.id === props.currentId ? " cur" : "")}
                    onClick={() => props.onPick(item.id)}
                  >
                    <Tooltip text={fav() ? "Remove from favorites" : "Add to favorites"} side="bottom">
                      <span
                        class={`indicators-favorite${fav() ? " is-active" : ""}`}
                        role="button"
                        aria-label={fav() ? "Remove from favorites" : "Add to favorites"}
                        aria-pressed={fav()}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleFavorite(item.id);
                        }}
                      >
                        <svg
                          viewBox="0 0 18 18"
                          width="16"
                          height="16"
                          fill={fav() ? "currentColor" : "none"}
                          stroke="currentColor"
                          stroke-width={fav() ? 0 : 1.2}
                          aria-hidden="true"
                        >
                          <path d="M9 2.2l1.96 4.02 4.44.62-3.22 3.1.78 4.44L9 12.78 5.26 14.4l.78-4.44-3.22-3.1 4.44-.62z" />
                        </svg>
                      </span>
                    </Tooltip>
                    <span data-no-translate>{item.name}</span>
                  </div>
                );
              }}
            </For>
            <Show when={!items().length}>
              <div class="none">No indicators found</div>
            </Show>
          </div>
        </div>
      </div>
    </div>
  );
}
