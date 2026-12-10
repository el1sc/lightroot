# Lightroot

A launcher for [TotK Recomp](https://github.com/valentderah/totk-pc-recomp), the native PC port of The Legend of Zelda: Tears of the Kingdom. It sits next to the port and uses the port's own files and setup tool, so it is not a fork. The interface is in English or German.

Up to version 1.2.1 it was called TotK Launcher. Lightroot picks up the old settings on its first start.

![Home page](docs/screenshots/home.png)

## What it does

- **First start.** Pick English or German (you can switch later, bottom left). Without a game folder, a setup guide walks you through the install. You choose a folder (default `%USERPROFILE%\Games\TotK Recomp`) and point it to the port's setup in Downloads, on the Desktop, in the target folder or as a zip, or let it download the setup from GitHub. Then you pick the base game, the update, your `prod.keys` and the game language, and it builds. Only the port's setup reads the keys; the launcher just passes the path on.
- **Home.** Start the game, see your playtime and your last save with its picture.
- **Settings.** Every key in `totk.ini`, with the texts of the in-game menu (F1) in the launcher's language, plus presets, search and an "All keys" view. It saves only while the game is closed, keeps every comment in the file and backs the file up to `<game folder>\launcher\ini-backups` first.
- **Mods.** Install from ZIP, 7z, RAR or a folder, also by dropping them on the window. Archives are unpacked with the `tar.exe` that comes with Windows; if one holds several mods, it asks which to install. Order (drag or arrows, the upper mod wins), on/off and "Use without its code" go into `totk.ini` as `mods_order`, `mods_disabled` and `mods_no_code` and apply at the next start. It points out:
  - mods nested one folder too deep, with a button to fix them;
  - empty folders and names the port can't use;
  - code patches and plugins, after which the first start rebuilds for a few minutes;
  - UltraCam, which the port refuses, and frame-rate mods made for emulators.

  Mods from emulator folders can be copied over. Removing a mod moves it to the Recycle Bin.
- **Saves.** Bring slots from Eden, yuzu, Fritchii, Citron, Sudachi, Suyu, Torzu, Ryujinx or any folder into the port, or give them back. Game version (1.0, 1.1/1.2, 1.4), playtime and picture are read from the save itself, and each slot shows whether it fits the port's game version. Every change starts with a backup in `<game folder>\launcher\backups` that you can restore.
- **Map.** Puts stamps on everything you still miss, straight into a port save. That covers Koroks, shrines, Lightroots, caves, enemies and more, up to 300 at a time, either the ones nearest to Link or the ones in map squares you choose, on Surface, Sky and Depths. All saves are backed up before it writes. The map picture is loaded from objmap-totk.zeldamods.org and can be switched off.
- **Build.** Check and repair the install, switch the game version, or get a new release of the port from GitHub and rebuild. Progress comes from the JSON events of the port's `python -m installer` and is shown in the launcher's language. Cancel sends Ctrl+Break to the setup, like the setup's own window does.

| | |
|---|---|
| ![Settings](docs/screenshots/settings.png) | ![Mods](docs/screenshots/mods.png) |
| ![Saves](docs/screenshots/saves.png) | ![Map](docs/screenshots/map.png) |

## What you need

- Windows 10 or 11, 64-bit.
- Your own dump of Tears of the Kingdom: the base game 1.0.0 and an update the port supports (1.1.0, 1.2.1 or 1.4.3 with port 0.5.2; it refuses 1.4.2), plus `prod.keys`.
- The TotK Recomp setup (`TotK-Setup-<version>-windows`). The launcher downloads it from the port's GitHub releases when you ask it to.

The launcher contains no game files, no keys and no Nintendo artwork.

## Download

Get `Lightroot-<version>-portable.exe` from [Releases](../../releases/latest) and run it; there is nothing to install.

The exe is not signed, so Windows SmartScreen warns on its first start ("More info", then "Run anyway"). It unpacks itself to the Temp folder every time, so it starts a few seconds slower than the unpacked build.

## Build from source

```powershell
npm install
npm start          # run the launcher
npm test           # run the tests
npm run dist       # dist\win-unpacked\Lightroot.exe and dist\Lightroot-<version>-portable.exe
```

If `npm start` says Electron failed to install (for example because install scripts are turned off), run `node node_modules/electron/install.js` once.

## Development notes

- `tools/gen-schema.py` generates `lib/schema.en.json` and `lib/schema.de.json` from the port's source: `runtime/cfg.c` (defaults and allowed values), `runtime/ui/menu.cpp` (tabs, groups, sliders), `runtime/ui_text.c` (English and German texts), `totk.ini.example` and `docs/settings.md`. Clone totk-pc-recomp to `../_ref/totk-pc-recomp` and run `npm run schema` after each port update.
- UI texts sit where they are used, as `L(german, english)`: `renderer/i18n.js` for the window, `lib/i18n.js` for the main process and error messages. Presets carry `{ de, en }`.
- `TOTK_LAUNCHER_SHOTS=<folder>` starts the app, saves screenshots of the pages listed in `TOTK_LAUNCHER_PAGES` and quits. Separate pages with `|`: `name` opens a page, `name:js` runs JavaScript after that, `-:js` stays on the current page.
- The port's newest save is not always in `profile\save\<uid>`. If Windows could not swap in a finished save, `profile\save-tx\ready-<n>` is newer and the next start swaps it in (`runtime/fs_host.c`). Import, export and the map therefore go through `saves.liveSaveDir()`.
- `renderer/map/` holds the save reader, stamp planner and marker data behind the map page. `renderer/mapview.js` loads them the first time the map opens.

## Credits

- [TotK Recomp](https://github.com/valentderah/totk-pc-recomp) by valentderah (MIT License). The setting texts come from its source.
- [savegame-editors](https://github.com/marcrobledo/savegame-editors) by Marc Robledo (MIT License): save format, flag lists and marker coordinates.
- [objmap-totk](https://objmap-totk.zeldamods.org) by zeldamods: marker names, map layers and the map picture.

The license texts are in [`licenses/`](licenses/).

This is a fan project. It is not affiliated with or endorsed by Nintendo. The Legend of Zelda: Tears of the Kingdom is a trademark of Nintendo.

Questions: Discord `eliyc`.
