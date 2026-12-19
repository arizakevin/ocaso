#!/bin/zsh
# Builds Ocaso: the web extension (dist/) and the Safari app that carries it.
#   ./build.sh            build only
#   ./build.sh install    build, then replace /Applications/Ocaso.app
#   ./build.sh update     pull the latest Dark Reader engine and site fixes first, then build and install
#   ./build.sh install-release   install the published, notarized release from GitHub instead of building
#   ./build.sh test       run the unit tests
set -euo pipefail
cd "${0:A:h}"

TEAM=S6L7V2TJK3   # Chelone Labs, LLC
MODE="${1:-}"
LSREGISTER=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister

install_app() {   # $1: the Ocaso.app to put in /Applications
  pkill -x Ocaso 2>/dev/null || true
  rm -rf /Applications/Ocaso.app
  cp -R "$1" /Applications/
  $LSREGISTER -u "$1" >/dev/null 2>&1 || true
  $LSREGISTER -f /Applications/Ocaso.app
  pluginkit -a "/Applications/Ocaso.app/Contents/PlugIns/Ocaso Extension.appex" || true
}

if [[ "$MODE" == "install-release" ]]; then
  TMP=$(mktemp -d)
  curl -fsSL -o "$TMP/Ocaso.zip" https://github.com/arizakevin/ocaso/releases/latest/download/Ocaso.zip
  unzip -q "$TMP/Ocaso.zip" -d "$TMP"
  spctl --assess --type execute "$TMP/Ocaso.app"   # refuses anything that isn't notarized
  install_app "$TMP/Ocaso.app"
  rm -rf "$TMP"
  echo "Installed the released /Applications/Ocaso.app ($(defaults read /Applications/Ocaso.app/Contents/Info CFBundleShortVersionString)). Turn it on in Safari → Settings → Extensions."
  exit 0
fi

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
  -project xcode/Ocaso/Ocaso.xcodeproj \
  -scheme Ocaso -configuration Release \
  -derivedDataPath build/dd \
  DEVELOPMENT_TEAM=$TEAM CODE_SIGN_STYLE=Manual CODE_SIGN_IDENTITY="Apple Development" \
  PROVISIONING_PROFILE_SPECIFIER="" \
  build
APP=build/dd/Build/Products/Release/Ocaso.app
echo "Built $APP"

if [[ "$MODE" == "install" ]]; then
  # install_app also drops the build copy's registration, so Safari only sees the installed one.
  install_app "$APP"
  rm -rf build
  echo "Installed /Applications/Ocaso.app. Turn it on in Safari → Settings → Extensions."
else
  # A build-only run leaves no second copy of the app behind.
  $LSREGISTER -u "$APP" >/dev/null 2>&1 || true
  rm -rf build
  echo "Build OK (build copy removed; use ./build.sh install to install)."
fi
