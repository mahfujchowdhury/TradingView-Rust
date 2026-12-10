import { Show } from "solid-js";
import { flagUrl } from "../../data/country-flags";

/** A country's flag, loaded lazily by the app's flag set (blank until it is). */
export function CountryFlag(props: { code?: string; class?: string }) {
  const url = () => flagUrl(props.code);
  return (
    <Show when={url()}>
      {(src) => <img class={props.class ?? "ot-country-flag"} src={src()} alt="" loading="lazy" />}
    </Show>
  );
}
