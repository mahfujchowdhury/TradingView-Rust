# Legacy OakScript archive

This folder preserves the legacy OakScript JavaScript strategy sources for **reading and export only**.
Pine Script v6 is the app's user-script runtime; these files are not the runtime and are not converted
automatically.

## What is here

```
legacy/oakscript/
  README.md          this file
  MIGRATION.md       how to get a legacy script out before removal
  strategies/        27 community strategy sources, from src/backtester/scripts/
  builtins/          18 built-in strategy files, from src/backtester/builtins/
  editor/            note on the indicator library's read-only built-in study sources
```

Each archived file is a verbatim copy of its original, with only a short header naming this archive and
the original path. The originals are still in place; nothing was moved or deleted.

The files are TypeScript modules of the OakScript API (`oakscriptjs` / `oakscriptjs/script`), not
standalone Pine or browser JavaScript. They are kept in their original form so the source can be read,
diffed and exported exactly as it was.

## Status

The OakScript user-script engine, worker, transforms, profiler and strategy adapter are being removed.
This archive is not bundled, imported by the app, compiled, or executed by any runtime. It has no package
manifest and is not part of the build.

## Why the scripts were not converted

OakScript JavaScript and Pine Script v6 have different APIs and semantics. Converting source silently
would corrupt scripts, so migration is deliberately manual: a person reads the archived source and
writes a Pine v6 script. New scripts created in the app are Pine.

See `MIGRATION.md` for the export path.
