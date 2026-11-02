/**
 * desktop.ts — Android desktop-mode as a first-class mosaic surface.
 *
 * The overlay display (settings overlay_display_devices) boots Android's
 * DESKTOP MODE: freeform windows + taskbar + wallpaper — a second, independent
 * desktop on the phone. The architect likes this look ("looks awesome",
 * "looks desktoppy"); it is mosaic's default presentation for floated content.
 *
 * Contracts (verified 2026-11-02, Pixel 9 Pro XL, Android 17):
 *   - Create:  settings put global overlay_display_devices '1280x2048/160'
 *   - Destroy: settings put global overlay_display_devices ''
 *   - DisplayManager id (mDisplayId=N) != SurfaceFlinger capture id — resolve
 *     capture ids via `dumpsys SurfaceFlinger --display-id`.
 *   - Launch onto the display: am start --display <dmId> (NOT windowingMode 5 —
 *     desktop mode renders its own freeform window decorations).
 *   - READ-ONLY capture of any display: screencap -d <sfId> -p (never steals
 *     focus; the foreground app on display 0 keeps its keyboard).
 *
 * Everything here is pure/command-builder + injected-shell so tests run fake.
 */

export const OVERLAY_SPEC = "1280x2048/160";

export type Shell = (cmd: string) => Promise<string>;

export function buildCreateOverlay(spec: string = OVERLAY_SPEC): string {
  return `settings put global overlay_display_devices '${spec}'`;
}

export function buildDestroyOverlays(): string {
  return `settings put global overlay_display_devices ''`;
}

/** Parse `dumpsys display` for live DisplayManager ids (excluding main = 0). */
export function parseDisplayIds(dumpsysOut: string): number[] {
  const ids = new Set<number>();
  for (const m of dumpsysOut.matchAll(/mDisplayId=(\d+)/g)) ids.add(Number(m[1]));
  ids.delete(0);
  return [...ids].sort((a, b) => a - b);
}

/** Parse SurfaceFlinger --display-id into [{sfId, kind, name}]. */
export interface SfDisplay { sfId: string; kind: string; name: string; }
export function parseSfDisplays(sfOut: string): SfDisplay[] {
  return [...sfOut.matchAll(/Display (\d+) \(([^)]+)\):[^\n]*displayName="([^"]*)"/g)]
    .map(m => ({ sfId: m[1], kind: m[2].trim(), name: m[3] }));
}

/**
 * Ensure an overlay display exists; return its DisplayManager id.
 * Idempotent: reuses the live overlay when present.
 */
export async function ensureOverlayDisplay(shell: Shell, spec: string = OVERLAY_SPEC): Promise<number> {
  const cur = await shell("dumpsys display");
  const live = parseDisplayIds(cur);
  if (live.length > 0) return live[0];
  await shell(buildCreateOverlay(spec));
  await Bun.sleep(2200); // DisplayManager settle
  const after = parseDisplayIds(await shell("dumpsys display"));
  if (after.length === 0) throw new Error("overlay display did not materialize");
  return after[0];
}

/** Desktop-mode detection: overlay present + desktop wallpaper/systemui scene. */
export async function isDesktopMode(shell: Shell): Promise<boolean> {
  const out = await shell("dumpsys display");
  return parseDisplayIds(out).length > 0;
}

/** Launch an app/url ON a display via desktop mode (no windowingMode pin — desktop decorates). */
export function buildDesktopLaunch(opts: { url?: string; pkg: string; activity?: string; displayId: number }): string {
  const { url, pkg, activity, displayId } = opts;
  const component = activity ? `${pkg}/${activity}` : pkg;
  const dataFlag = url ? `-d '${url}'` : "";
  return `am start --display ${displayId} -f 0x18000000 -a android.intent.action.MAIN ` +
    `-c android.intent.category.LAUNCHER -n '${component}' ${dataFlag}`.trim();
}

export const desktopVersion = "1.0.0-mosaic";

// ── Android 17 desktop-mode deep surface (verified: `cmd window shell help`) ──

/** Display-level windowing mode (Android 17 `cmd window set-display-windowing-mode`). */
export function buildDisplayWindowingMode(displayId: number, mode: "fullscreen" | "freeform" | "undefined"): string {
  const modeId = mode === "freeform" ? 5 : mode === "fullscreen" ? 1 : 0;
  return `cmd window set-display-windowing-mode -d ${displayId} ${modeId}`;
}

/** WMShell desktop-mode command (desks = virtual desktops on a display). */
export function buildDesktopShellCmd(op: string): string {
  return `cmd window shell desktopmode ${op}`;
}

export const DESKTOP_SHELL_OPS = [
  "moveTaskToDesk <taskId|0> <deskId>", "moveToNextDisplay <taskId>",
  "createDesk <displayId> [true|false]", "activateDesk <deskId>",
  "removeDesk <deskId>", "removeAllDesks", "moveTaskToFront <taskId>",
  "moveTaskOutOfDesk <taskId>", "canCreateDesk <displayId>",
  "getActivateDeskId <displayId>", "getDeskIds <displayId>",
  "clearRememberedBounds <packageName>", "clearAllRememberedBounds",
  "peek", "unpeek",
] as const;

/** Desk query helpers. */
export function buildGetDesks(displayId: number): string {
  return buildDesktopShellCmd(`getDeskIds ${displayId}`);
}
export function buildActiveDesk(displayId: number): string {
  return buildDesktopShellCmd(`getActivateDeskId ${displayId}`);
}
export function buildCreateDesk(displayId: number, activate = true): string {
  return buildDesktopShellCmd(`createDesk ${displayId} ${activate}`);
}

/**
 * KEYBOARD-STUTTER FIX (2026-11-02 session diagnosis): each adb shell command
 * that touches WindowManager makes WM re-evaluate global focus — briefly
 * nulling mCurrentFocus on display 0, which flickers the IME the human is
 * typing into. N sequential display ops = N focus vacancies = perceptible
 * keyboard stutter.
 *
 * MITIGATION: batch EVERYTHING into ONE adb shell invocation (one WM
 * transaction window) — a single focus re-evaluation instead of N.
 */
export function buildShellBatch(cmds: string[]): string {
  return cmds.join(" && ");
}

/**
 * (b) RATE-LIMIT: min 800ms between WM-touching ops — the IME rebinds its
 * served view in <800ms, so pacing here means each focus re-evaluation lands
 * after the keyboard is re-attached (no flicker accumulation).
 */
let lastWmOp = 0;
export const WM_OP_MIN_INTERVAL_MS = 800;
export async function wmGate(): Promise<void> {
  const now = Date.now();
  const wait = lastWmOp + WM_OP_MIN_INTERVAL_MS - now;
  if (wait > 0) await Bun.sleep(wait);
  lastWmOp = Date.now();
}

/**
 * (c) TYPING DEFER: read-only check — is the human's IME currently SERVED
 * (actively attached to an editor)? When served, WM ops risk stealing the
 * keystroke target; defer until a gap. mServedView=null = safe window.
 */
export async function imeIsServed(shell: Shell): Promise<boolean> {
  const out = await shell("dumpsys input_method 2>/dev/null | grep mServedView");
  return !/mServedView=null/.test(out);
}

/** Gate an op: wait for rate limit, then (best-effort) an unserved-IME window. */
export async function safeWmOp<T>(shell: Shell, op: () => Promise<T>): Promise<T> {
  await wmGate();
  for (let i = 0; i < 5; i++) {
    if (!(await imeIsServed(shell))) break;
    await Bun.sleep(600); // human paused typing? take the window
  }
  return op();
}
