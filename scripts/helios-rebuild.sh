#!/bin/sh
# Builds Helios.app from this checkout and stages it in ~/.helios2/updates. Helios shows a Restart
# toast (now, or when it next opens) and installs the build on click.
# Usage: vp run helios:rebuild [--install]    (HELIOS_HOME overrides ~/.helios2)
#   --install puts the build in /Applications right away. Only with Helios quit: a running app
#   must not have its bundle replaced, and agents' shells cannot always see whether it runs.
set -eu
cd "$(dirname "$0")/.."

home="${HELIOS_HOME:-$HOME/.helios2}"
updates="$home/updates"
out="$home/build"
app_path=/Applications/Helios.app
arch=$(uname -m | sed 's/x86_64/x64/')
commit=$(git rev-parse --short=12 HEAD)
[ -n "$(git status --porcelain)" ] && commit="$commit-dirty"
subject=$(git log -1 --format=%s)

# Agents' shells carry other PATHs: use the repo's Node, corepack's pnpm and Homebrew's cargo.
node_version=$(sed -n 's/.*"node": "\([0-9.]*\)".*/\1/p' package.json | head -1)
node_bin="$HOME/.volta/tools/image/node/$node_version/bin"
[ -d "$node_bin" ] && PATH="$node_bin:$PATH"
PATH="$PWD/node_modules/.bin:$PATH:/opt/homebrew/bin:$HOME/.cargo/bin"
# Node 26 ships no corepack; run the repo's pnpm from corepack's cache, filling it on first use.
pnpm_version=$(sed -n 's/.*"packageManager": "pnpm@\([0-9.]*\)".*/\1/p' package.json)
pnpm_js="$HOME/.cache/node/corepack/v1/pnpm/$pnpm_version/bin/pnpm.mjs"
[ -f "$pnpm_js" ] || npx --yes corepack "pnpm@$pnpm_version" --version >/dev/null
mkdir -p "$home/bin"
printf '#!/bin/sh\nexec node "%s" "$@"\n' "$pnpm_js" >"$home/bin/pnpm"
chmod +x "$home/bin/pnpm"
PATH="$home/bin:$PATH"
export PATH

echo "helios-rebuild: building $commit ($subject)"
rm -rf "$out"
node scripts/build-desktop-artifact.ts --platform mac --target dir --arch "$arch" --output-dir "$out"
built=$(find "$out" -maxdepth 2 -name Helios.app -type d | head -1)
[ -n "$built" ] || { echo "helios-rebuild: no Helios.app in $out" >&2; exit 1; }

mkdir -p "$updates"
rm -rf "$updates/Helios.app"
mv "$built" "$updates/Helios.app"
rm -rf "$out"
node -e 'const [file, commit, subject] = process.argv.slice(1);
require("fs").writeFileSync(file, JSON.stringify({ commit, subject, builtAt: new Date().toISOString() }));' \
  "$updates/ready.json.tmp" "$commit" "$subject"
# The app watches for ready.json; renaming it in place makes it appear complete.
mv "$updates/ready.json.tmp" "$updates/ready.json"

if [ "${1:-}" != "--install" ]; then
  echo "helios-rebuild: staged $commit. Helios shows a Restart toast; click it to apply."
else
  rm -rf "$updates/previous.app"
  [ -d "$app_path" ] && mv "$app_path" "$updates/previous.app"
  mv "$updates/Helios.app" "$app_path"
  mv -f "$updates/ready.json" "$updates/installed.json"
  echo "helios-rebuild: installed $commit at $app_path."
fi
