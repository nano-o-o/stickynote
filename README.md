# stickynote

A sticky-note app for Windows. Each note is its own frameless window that sits on the desktop behind your programs.

Built with Tauri 2 (Rust, WebView2), TypeScript, Vite and TipTap.

## Features
- Rich text: bold, italic, underline, strikethrough, any installed font, size, text color, highlight, line and paragraph spacing
- Lists: bullets, numbering, checklists, nesting with Tab / Shift+Tab
- Censor: hide selected text behind a bar or blur, click to reveal (screen only; the file keeps the text)
- Move selected text by dragging it or with Alt+Up / Alt+Down
- Per-note design: color, saved favorite colors, top bar color, text color, font, background (plain, lined, grid, dots), corners, border, shadow, opacity, width and height sliders, title show/hide and position (left, center, right), censor style
- "Use as default for new notes" copies a note's design into the defaults
- Pin a note above the others, lock it read-only, fit its height to the text, give it a title (styled with the toolbar)
- Hold the middle mouse button anywhere on a note to move it
- Notes stay on the desktop when you click Show Desktop or the desktop itself
- Tray menu: new note, show all, show a single note (by title), settings, quit
- Settings window: live preview, defaults for new notes, start with Windows (off by default), reset to factory defaults, back up notes to `Documents\stickynote-backup`
- Notes are saved automatically as JSON files in the app's data folder under `%APPDATA%`. No cloud or sync.

## Shortcuts
- `Esc` or the X button: hide the note (bring it back with Show all or Show note in the tray)
- `Ctrl+Shift+N`: new note
- `Ctrl+Alt+S`: show all notes from anywhere (global; does nothing if another app owns it)
- Right-click: floating formatting toolbar

## Install
Download the setup exe from the [Releases](https://github.com/nano-o-o/stickynote/releases) page and run it. It installs per user, no admin rights needed. The installer is unsigned, so SmartScreen may warn: choose More info, then Run anyway.

Upgrading from 0.1.x (named "Sticky Notes"): uninstall the old version first, because the program is now called `stickynote`. Your notes and settings are kept.

## Backup
Settings has a Back up notes button. It copies your notes and settings to `Documents\stickynote-backup` (overwriting the previous backup). To restore, close the app and copy the files back into the app's data folder under `%APPDATA%`.

## Development
Requires Node, Rust (rustup) and the Visual Studio C++ Build Tools.

```
npm install
npm run tauri dev
```

The first run compiles for a few minutes. Run only one dev instance at a time (port 1420).

## Build
```
npm run tauri build
```

This produces `src-tauri\target\release\bundle\nsis\stickynote_<version>_x64-setup.exe`, a per-user installer (no admin rights needed) with an uninstaller. The plain exe is `src-tauri\target\release\stickynote.exe`. Start with Windows is only registered by release builds. Close the running app before rebuilding, or the exe can't be replaced.
