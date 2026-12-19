#!/bin/zsh
# Builds a public release of Ocaso: Developer ID signed, notarized and stapled, zipped as Ocaso.zip.
# Uploads it to a DRAFT GitHub release; publishing it is a separate, deliberate step
# (`gh release edit vX.Y.Z --draft=false`). Drafts don't count as "latest".
#
#   ./release.sh 1.0.0            build, notarize, draft release v1.0.0
#   ./release.sh 1.0.0 --local    build and notarize only; leaves Ocaso.zip in build/release
#
# Needs, on this Mac:
#   - the "Developer ID Application: Chelone Labs, LLC (S6L7V2TJK3)" certificate in the login keychain
#   - the notarytool keychain profile "chelonelabs-notary"
# The version must match "version" in src/manifest.json, which Safari shows for the extension.
set -euo pipefail
cd "${0:A:h}"

VERSION="${1:-}"
LOCAL=0
[[ "${2:-}" == "--local" ]] && LOCAL=1
[[ "$VERSION" =~ '^[0-9]+\.[0-9]+\.[0-9]+$' ]] || { echo "usage: ./release.sh X.Y.Z [--local]" >&2; exit 2; }

TEAM=S6L7V2TJK3
IDENTITY="Developer ID Application: Chelone Labs, LLC ($TEAM)"
NOTARY_PROFILE=chelonelabs-notary
REPO=arizakevin/ocaso
OUT=build/release
ARCHIVE="$OUT/Ocaso.xcarchive"
EXPORT="$OUT/export"
ZIP="$OUT/Ocaso.zip"
LSREGISTER=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister

grep -q "\"version\": \"$VERSION\"" src/manifest.json || { echo "src/manifest.json does not say version $VERSION." >&2; exit 1; }
if (( ! LOCAL )); then
  [[ -z "$(git status --porcelain)" ]] || { echo "Commit or stash your changes first: a release is built from a commit." >&2; exit 1; }
  gh release view "v$VERSION" -R "$REPO" >/dev/null 2>&1 && { echo "v$VERSION already exists on GitHub." >&2; exit 1; }
fi
security find-identity -v -p codesigning | grep -q "$IDENTITY" || { echo "Missing certificate: $IDENTITY" >&2; exit 1; }

# Dark Reader's build tools (rollup, TypeScript) are reused for our own bundles.
(
  cd upstream
  [[ -d node_modules && node_modules -nt package-lock.json ]] || npm ci --no-audit --no-fund
)
[[ -e node_modules ]] || ln -s upstream/node_modules node_modules
node tools/test.mjs >/dev/null || { echo "Unit tests failed." >&2; exit 1; }
node tools/bundle.mjs

rm -rf build; mkdir -p "$OUT"
BUILD_NUMBER=$(date +%Y%m%d%H%M%S)

echo "Archiving $VERSION ($BUILD_NUMBER)…"
xcodebuild -project xcode/Ocaso/Ocaso.xcodeproj -scheme Ocaso -configuration Release \
  -destination "generic/platform=macOS" -archivePath "$ARCHIVE" -derivedDataPath build/dd archive -quiet \
  CODE_SIGN_STYLE=Manual CODE_SIGN_IDENTITY="$IDENTITY" DEVELOPMENT_TEAM="$TEAM" \
  PROVISIONING_PROFILE_SPECIFIER="" OTHER_CODE_SIGN_FLAGS="--timestamp" \
  MARKETING_VERSION="$VERSION" CURRENT_PROJECT_VERSION="$BUILD_NUMBER"

cat > "$OUT/ExportOptions.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>method</key><string>developer-id</string>
  <key>signingStyle</key><string>manual</string>
  <key>signingCertificate</key><string>Developer ID Application</string>
  <key>teamID</key><string>$TEAM</string>
</dict></plist>
PLIST
xcodebuild -exportArchive -archivePath "$ARCHIVE" -exportPath "$EXPORT" -exportOptionsPlist "$OUT/ExportOptions.plist" -quiet
APP="$EXPORT/Ocaso.app"
codesign --verify --deep --strict "$APP"

echo "Notarizing (usually a few minutes)…"
ditto -c -k --norsrc --noextattr --keepParent "$APP" "$OUT/notarize.zip"
SUBMISSION=$(xcrun notarytool submit "$OUT/notarize.zip" --keychain-profile "$NOTARY_PROFILE" --output-format json | sed -n 's/.*"id" *: *"\([^"]*\)".*/\1/p')
[[ -n "$SUBMISSION" ]] || { echo "Notarization upload failed." >&2; exit 1; }
echo "Submission $SUBMISSION"
# A dropped connection doesn't cancel the submission, so keep waiting on the same one instead of starting over.
STATUS=""
for attempt in {1..5}; do
  STATUS=$(xcrun notarytool wait "$SUBMISSION" --keychain-profile "$NOTARY_PROFILE" --timeout 45m --output-format json 2>/dev/null \
    | sed -n 's/.*"status" *: *"\([^"]*\)".*/\1/p') || true
  [[ -n "$STATUS" ]] && break
  echo "Lost the connection while waiting (try $attempt); waiting again…"; sleep 30
done
if [[ "$STATUS" != "Accepted" ]]; then
  echo "Notarization ended with status '${STATUS:-unknown}'. Log: xcrun notarytool log $SUBMISSION --keychain-profile $NOTARY_PROFILE" >&2
  exit 1
fi
xcrun stapler staple "$APP"
rm "$OUT/notarize.zip"
ditto -c -k --norsrc --noextattr --keepParent "$APP" "$ZIP"

# Check the zip the way people open it.
CHECK=$(mktemp -d)
unzip -q "$ZIP" -d "$CHECK"
[[ -z "$(find "$CHECK" -name '._*')" ]] || { echo "The zip contains ._ files." >&2; exit 1; }
codesign --verify --deep --strict "$CHECK/Ocaso.app"
xcrun stapler validate -q "$CHECK/Ocaso.app"
spctl --assess --type execute --verbose=2 "$CHECK/Ocaso.app"
$LSREGISTER -u "$CHECK/Ocaso.app" >/dev/null 2>&1 || true
rm -rf "$CHECK"

# Homebrew cask for the tap (github.com/arizakevin/homebrew-tap, Casks/ocaso.rb). Copy it there after
# publishing the release. Kept in build/ so it survives the cleanup below.
SHA256=$(shasum -a 256 "$ZIP" | awk '{print $1}')
cat > build/ocaso.rb <<RUBY
cask "ocaso" do
  version "$VERSION"
  sha256 "$SHA256"

  url "https://github.com/$REPO/releases/download/v#{version}/Ocaso.zip"
  name "Ocaso"
  desc "Dark mode for every website in Safari"
  homepage "https://www.chelonelabs.xyz/tools/ocaso"

  livecheck do
    url :url
    strategy :github_latest
  end

  depends_on macos: :ventura

  app "Ocaso.app"

  uninstall quit: "com.chelonelabs.ocaso"

  zap trash: [
    "~/Library/Containers/com.chelonelabs.ocaso",
    "~/Library/Containers/com.chelonelabs.ocaso.Extension",
  ]

  caveats <<~EOS
    Turn Ocaso on in Safari: Settings, Extensions, Ocaso, then Always Allow on Every Website.
  EOS
end
RUBY

# Don't leave build copies registered: Safari should only see the installed app. Archiving registers a copy
# inside build/dd too, and a registered copy that no longer exists hides the extension in Safari.
find build -name 'Ocaso.app' -type d -prune -print0 | while IFS= read -r -d '' COPY; do
  $LSREGISTER -u "$COPY" >/dev/null 2>&1 || true
done
rm -rf "$ARCHIVE" "$EXPORT" "$OUT/ExportOptions.plist" build/dd
if (( LOCAL )); then
  echo "Built $ZIP and build/ocaso.rb (not uploaded). Delete build/ when done."
  exit 0
fi

gh release create "v$VERSION" "$ZIP" -R "$REPO" --draft --title "Ocaso $VERSION" \
  --notes "Download **Ocaso.zip**, unzip it and move Ocaso to Applications. Open it once, then turn it on in Safari: Settings, Extensions, Ocaso, Always Allow on Every Website. Requires macOS 13 or later and Safari."
rm -rf "$OUT"
echo "Draft release v$VERSION created. Check it, then publish: gh release edit v$VERSION -R $REPO --draft=false"
echo "Then copy build/ocaso.rb to the tap's Casks/ folder and push it."
