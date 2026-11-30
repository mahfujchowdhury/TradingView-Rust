# Getting a legacy script out

OakScript JavaScript is no longer the runtime. The old editor worker and engine are removed. Export anything you
want to keep. The app does not convert these scripts to Pine automatically.

## Stored legacy scripts

1. Open the Pine editor and open the script (Script menu > Open script…, or the study's "Source code" action).
   A legacy script shows a read-only migration banner.
2. Use the banner's **Export script…** link, or Script menu > **Export script…**, to save the source as a `.js`
   file. You can also select the whole source in the editor and copy it to a file of your own.

Stored scripts are kept in the app's local key-value store. Deleting a script, or removing the old engine, can
leave no copy behind, so export before that happens.

## Built-in studies with a source

A built-in study's source opens read-only. Use **Make a copy…** (or "make a copy" in the read-only
banner) and then export the copy, or export the source straight from the read-only view. The archive in
`legacy/oakscript/` is a second copy of the strategy sources that used to back the built-in strategy
set.

## Data plugins

A data plugin's script also opens read-only; export it the same way if you need its source.

## Rule for new scripts

New scripts are **Pine Script v6**. The app creates new scripts from a Pine template and does not turn
archived JavaScript into Pine. A conversion is a manual rewrite against the Pine v6 API.
