#!/bin/zsh
# Builds Nightglade: the web extension (dist/) and the Safari app that carries it.
#   ./build.sh            build only
#   ./build.sh install    build, then replace /Applications/Nightglade.app
#   ./build.sh update     pull the latest Dark Reader engine and site fixes first, then build and install
#   ./build.sh test       run the unit tests
set -euo pipefail
cd "${0:A:h}"

TEAM=S6L7V2TJK3   # Chelone Labs, LLC
MODE="${1:-}"
LSREGISTER=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister

if [[ "$MODE" == "update" ]]; then
  git -C upstream fetch --depth 50 origin main
  git -C upstream checkout --detach origin/main
  MODE=install
fi

# Dark Reader's build tools (rollup, TypeScript) are reused for our own bundles.
(
  cd upstream
  [[ -d node_modules && node_modules -nt package-lock.json ]] || npm ci --no-audit --no-fund
)
[[ -e node_modules ]] || ln -s upstream/node_modules node_modules

if [[ "$MODE" == "test" ]]; then
  exec node tools/test.mjs
fi

# 1. The web extension.
node tools/bundle.mjs

# 2. The Safari app. The Xcode project references the files in dist/.
rm -rf build
xcodebuild -quiet \
  -project xcode/Nightglade/Nightglade.xcodeproj \
  -scheme Nightglade -configuration Release \
  -derivedDataPath build/dd \
  DEVELOPMENT_TEAM=$TEAM CODE_SIGN_STYLE=Manual CODE_SIGN_IDENTITY="Apple Development" \
  PROVISIONING_PROFILE_SPECIFIER="" \
  build
APP=build/dd/Build/Products/Release/Nightglade.app
echo "Built $APP"

if [[ "$MODE" == "install" ]]; then
  pkill -x Nightglade 2>/dev/null || true
  rm -rf /Applications/Nightglade.app
  cp -R "$APP" /Applications/
  # Drop the build copy so Safari and Launch Services only see the installed one.
  $LSREGISTER -u "$APP" >/dev/null 2>&1 || true
  rm -rf build
  $LSREGISTER -f /Applications/Nightglade.app
  pluginkit -a "/Applications/Nightglade.app/Contents/PlugIns/Nightglade Extension.appex" || true
  echo "Installed /Applications/Nightglade.app. Turn it on in Safari → Settings → Extensions."
else
  # A build-only run leaves no second copy of the app behind.
  $LSREGISTER -u "$APP" >/dev/null 2>&1 || true
  rm -rf build
  echo "Build OK (build copy removed; use ./build.sh install to install)."
fi
