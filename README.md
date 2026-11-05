# Sticky Notes

A sticky-note app for Windows. Each note is its own frameless window that sits on the desktop behind your programs.

Built with Tauri 2 (Rust, WebView2), TypeScript, Vite and TipTap.

## Features
- Rich text: bold, italic, underline, strikethrough, any installed font, size, text color, highlight, line and paragraph spacing
- Lists: bullets, numbering, checklists, nesting with Tab / Shift+Tab
- Per-note design: color, top bar color, background (plain, lined, grid, dots), corners, border, shadow, opacity
- Pin a note above the others, fit its height to the text, rename it with a title
- Tray menu: new note, show all, settings, quit
- Settings window: defaults for new notes, start with Windows (off by default), reset to factory defaults
- Notes are saved automatically as JSON files in `%APPDATA%\com.wasin.stickynotes\notes`. No cloud or sync.

## Shortcuts
- `Esc`: hide the note (bring it back with Show all in the tray)
- Right-click: floating formatting toolbar

## Install
Download the setup exe from the [Releases](https://github.com/nano-o-o/stickynote/releases) page and run it. It installs per user, no admin rights needed. The installer is unsigned, so SmartScreen may warn: choose More info, then Run anyway.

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

This produces `src-tauri\target\release\bundle\nsis\Sticky Notes_<version>_x64-setup.exe`, a per-user installer (no admin rights needed) with an uninstaller. The plain exe is `src-tauri\target\release\stickynotes.exe`. Start with Windows is only registered by release builds. Close the running app before rebuilding, or the exe can't be replaced.
