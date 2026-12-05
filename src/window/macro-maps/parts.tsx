import { Show } from "solid-js";
import { flagUrl } from "../../data/country-flags";

/** A country's flag, loaded lazily by the app's flag set (blank until it is). */
export function CountryFlag(props: { code?: string; class?: string }) {
  const url = () => flagUrl(props.code);
  return (
    <Show when={url()}>
      {(src) => <img class={props.class ?? "mm-flag"} src={src()} alt="" loading="lazy" />}
    </Show>
  );
}

const STAR_POINTS = (() => {
  const points: string[] = [];
  for (let i = 0; i < 10; i++) {
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const radius = i % 2 ? 4.1 : 9.2;
    points.push(`${(14 + radius * Math.cos(angle)).toFixed(2)},${(14.6 + radius * Math.sin(angle)).toFixed(2)}`);
  }
  return points.join(" ");
})();

/** The dialog's favorite star. */
export function StarIcon(props: { filled: boolean }) {
  return (
    <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
      <polygon
        points={STAR_POINTS}
        fill={props.filled ? "#f5a623" : "none"}
        stroke={props.filled ? "#f5a623" : "currentColor"}
        stroke-width="1.3"
        stroke-linejoin="round"
      />
    </svg>
  );
}
