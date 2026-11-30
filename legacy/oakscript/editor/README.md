# Built-in study sources

The source code shown for built-in studies does **not** live in this archive. It comes from
`lightweight-charts-indicators/sources` as JavaScript written in the library's convention (importing
`oakscriptjs` and the library helpers).

In the app those sources are shown read-only under the script id `builtin:<typeId>`. They carry the
policy `language: "javascript"` and `runnable: false`, so the editor only displays them and never
compiles or runs them as Pine. "Make a copy" creates a stored script from the source; an export from the
script menu saves it as a file.

The whole indicator library is **not** copied here. It is large, remains a runtime dependency for chart
studies, and is not part of this legacy strategy archive.
