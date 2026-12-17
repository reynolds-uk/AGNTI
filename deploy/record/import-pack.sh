#!/bin/sh
# Loads a Project Pack from a folder on the Record machine into its record.
set -eu

if [ "$#" -ne 1 ]; then
  echo "usage: import-pack.sh <pack folder>" >&2
  exit 1
fi

if [ "$(id -u)" -eq 0 ]; then
  echo "import-pack.sh must not be run as root" >&2
  exit 1
fi

if [ -z "${AGNTI_DATA_DIR:-}" ]; then
  echo "AGNTI_DATA_DIR is not set" >&2
  exit 1
fi

pack="$1"
if [ ! -d "$pack" ]; then
  echo "the pack folder does not exist" >&2
  exit 1
fi

if [ ! -f "$pack/pack.json" ]; then
  echo "the pack folder holds no pack.json" >&2
  exit 1
fi

repository=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)

exec node "$repository/apps/server/src/packs/cli.ts" "$pack" "$AGNTI_DATA_DIR"
