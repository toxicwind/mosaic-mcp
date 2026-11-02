# headless-android-desktop — existing art (researched 2026-11-02)

The architect expected this to exist ("im sure it exists — global github forge repo
search"). Verified candidates from the live web search:

| Repo | What it does | Fit for mosaic-mcp |
|---|---|---|
| `gibsson/headless-android` | headless Android automation | closest match found via blackbird repo search |
| `bravoyush/FreeformShell` | Android WM overlay for freeform/desktop mode (Kotlin, shizuku) | complements our `mosaic_overlay*` — could vendor its freeform tricks |
| `gysosin/droidpier` | runs Android apps in desktop windows on Linux over adb/scrcpy | alternative headless host, not Pixel-native |
| `kamjin3086/steamdeck-desktop-voice-input` | LSPosed unlock of A17 desktop mode on external displays (SmartDock, Alt+Tab) | our overlay-display trick is the same lane; LSPosed gives real second-display |
| `igorb200828/Android_16_Desktop_Experience_Enabler` | LSPosed: enable desktop-experience dev toggle | A16-only, useful reference |
| `dotnetdreamer/open-android-dex` | DeX-like desktop incl. headless via scrcpy/QEMU | general-purpose, not Pixel-specific |

## Mosaic integration stance (2026-11-02)

mosaic-mcp already implements the A17 native surface (display windowing-mode,
desks API, overlay displays, screencap SF-id mirror, keyboard-safe batching —
19 tools, TDD 51 green). The candidates are for **cross-pollination, not
replacement**:
- `FreeformShell` → borrow its window-decoration/freeform edge cases.
- The LSPosed modules → the external-display unlock lane if we ever want a REAL
  second monitor instead of the overlay display.
- `headless-android` → a possible headless host for CI-grade device testing.

Re-verify each repo's live state (stars, last commit) before vendoring; the
2026-11-02 search was via search-engine snippets, not GitHub API.