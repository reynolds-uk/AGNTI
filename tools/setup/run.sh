#!/bin/sh
# Starts one of AGNTI's two programs with Node:   run.sh <the Node it was set up with> <its arguments>
# A Node that a version manager put in goes away when it is updated. Then the newest one that is here takes its place.
fits() { [ -x "$1" ] && "$1" -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 18) ? 0 : 1)' 2>/dev/null; }
node=$1; shift
if ! fits "$node"; then
  found=
  for n in /opt/homebrew/bin/node /usr/local/bin/node /usr/bin/node "$HOME/.volta/bin/node" "$HOME/.asdf/shims/node" "$HOME/.local/share/mise/shims/node" \
    "$HOME"/.nvm/versions/node/*/bin/node "$HOME"/.local/share/fnm/node-versions/*/installation/bin/node "$HOME/Library/Application Support/fnm/node-versions"/*/installation/bin/node; do
    if fits "$n"; then found=$n; fi
  done
  if [ -z "$found" ]; then echo "AGNTI cannot start: Node 22.18 or newer is not at $node any more, nor anywhere else it looks. Put it in from https://nodejs.org and run ./setup"; exit 1; fi
  echo "Node is not at $node any more. Going on with $found. Run ./setup to make that last."
  node=$found
fi
exec "$node" "$@"
