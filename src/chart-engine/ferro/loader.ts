/*
 * Loads FerroChart's WebAssembly module once for every chart on the page.
 *
 * The module is imported as a URL so Vite emits it once (hashed in a build,
 * served from the file system in dev) and the app fetches it from the same
 * origin. The default loader inside wasm-bindgen resolves the file next to
 * its own chunk, which is not where Vite puts it.
 */
import init from "@ferrochart/core";
// Vite emits the package's .wasm file once and returns its URL. The relative
// path is the package's only allowed shape (its exports map has no .wasm
// subpath), and `?url` keeps the file out of the JavaScript bundle.
import wasmUrl from "../../../node_modules/@ferrochart/core/ferrochart_wasm_bg.wasm?url";

let started: Promise<void> | null = null;

/** Resolves when the module is ready; a failed load is retried next call. */
export function loadFerroChart(): Promise<void> {
  if (!started) {
    started = init({ module_or_path: wasmUrl }).then(() => undefined);
    started.catch(() => {
      started = null;
    });
  }
  return started;
}

// Start the app's loader at module load. FerroChart's own loader resolves
// the wasm next to its Vite chunk, which the dev server answers with HTML;
// starting ours first makes wasm-bindgen use the correct URL.
void loadFerroChart();
