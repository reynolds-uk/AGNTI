#!/bin/sh
# Starts one of AGNTI's two programs with Node:   run.sh <the Node it was set up with> <its arguments>
# A Node that a version manager put in goes away when it is updated. Then the newest one that is here takes its place.
# For ./setup:   run.sh --fits <a Node> says whether it is new enough, and   run.sh --find   names one that is.
# Node 23 ran TypeScript by itself only from 23.6 on.
fits() { [ -x "$1" ] && "$1" -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 23 || (a === 23 && b >= 6) || (a === 22 && b >= 18) ? 0 : 1)' 2>/dev/null; }
find_one() {
  found=
  for n in /opt/homebrew/bin/node /usr/local/bin/node /usr/bin/node "$HOME/.volta/bin/node" "$HOME/.asdf/shims/node" "$HOME/.local/share/mise/shims/node" \
    "$HOME"/.nvm/versions/node/*/bin/node "$HOME"/.local/share/fnm/node-versions/*/installation/bin/node "$HOME/Library/Application Support/fnm/node-versions"/*/installation/bin/node; do
    if fits "$n"; then found=$n; fi
  done
  [ -n "$found" ]
}
case $1 in
  --fits) fits "$2"; exit;;
  --find) find_one && echo "$found"; exit;;
esac
node=$1; shift
if ! fits "$node"; then
  setup="${0%tools/setup/run.sh}setup"
  if ! find_one; then echo "AGNTI cannot start: Node 22.18 or newer is not at $node any more, nor anywhere else it looks. Put it in from https://nodejs.org/en/download and run $setup"; exit 1; fi
  echo "Node is not at $node any more. Going on with $found. Run $setup to make that last."
  node=$found
fi
exec "$node" "$@"
