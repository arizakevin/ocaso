<img src="docs/icon.png" width="96" alt="Ocaso icon">

# Ocaso

Dark mode for every website in Safari. The popup opens at once, and a switch applies to open pages without a reload.

Free and open source, for macOS 13 or later. No accounts and no analytics. [See it in action](https://www.chelonelabs.xyz/tools/ocaso).

Ocaso uses the theme engine of [Dark Reader](https://github.com/darkreader/darkreader) (MIT) with its own popup, settings and background script. It is a separate project, not affiliated with Dark Reader.

## Install

1. Download [Ocaso.zip](https://github.com/arizakevin/ocaso/releases/latest/download/Ocaso.zip) and unzip it.
2. Move Ocaso to your Applications folder and open it once.
3. In Safari, open Settings → Extensions, turn on **Ocaso**, then choose **Always Allow on Every Website**.

Or with [Homebrew](https://brew.sh):

```bash
brew install --cask arizakevin/tap/ocaso
```

Turn any other dark-mode extension off, or both will recolour the page.

## Use

- **Click** the toolbar icon for the switch, "Darken this site", and brightness, contrast, sepia and grayscale.
- **⌥⇧D** turns Ocaso on or off. **⌥⇧A** does the same for the current site.
- **Sites and settings…** lists the sites that stay light and the sites that are always darkened, and imports a Dark Reader settings file.

Sites that are dark already are left alone. If Ocaso gets one wrong, "Darken anyway" in the popup fixes it.

## Build it yourself

You need Xcode, Node.js and an Apple Development certificate (set your team in `build.sh`).

```bash
git clone --recurse-submodules https://github.com/arizakevin/ocaso.git
```

```bash
./build.sh install
```

This replaces the copy in Applications. `./build.sh update` pulls the latest Dark Reader engine and site fixes first.

[How it works, layout, tests and notes](docs/DETAILS.md)

## Support

If Ocaso helps you, star this repository, [sponsor me on GitHub](https://github.com/sponsors/arizakevin) or [support my work on Ko-fi](https://ko-fi.com/kevinariza). Found a problem? [Open an issue](https://github.com/arizakevin/ocaso/issues).

## License

The code is under the [MIT License](LICENSE). Dark Reader's engine and site fixes keep their own MIT licence. See [NOTICE](NOTICE). The Ocaso name and icon are not included.
