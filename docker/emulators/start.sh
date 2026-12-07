#!/bin/sh
# Starts the emulators as the demo-antwork project, keeping their state between
# runs in /srv/data (a named volume). The export goes one level down, because
# the CLI replaces the export directory and cannot replace a mount point.
# `--import` fails on a directory that is not an export, so it is only passed
# once a first run has written one.
set -e
EXPORT=/srv/data/export
set -- emulators:start --only firestore,auth,storage --project demo-antwork --export-on-exit "$EXPORT"
if [ -f "$EXPORT/firebase-export-metadata.json" ]; then
  set -- "$@" --import "$EXPORT"
fi
# exec, so the stop signal (SIGINT, compose.yaml) reaches the CLI, which exports
# before it exits.
exec firebase "$@"
