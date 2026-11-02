/**
 * ops.ts — flotilla device operations on @devicefarmer/adbkit (v4-correct).
 *
 * adbkit v4: DeviceClient.shell() returns a Socket stream — read via the
 * socketText() helper. screencap()/startActivity() are native methods, not
 * shell strings.
 */
import { deviceClient, shellText, ensureDevice } from "./device.ts";
import { isBrowserFocus } from "../focus.ts";

export interface Capture { file: string; bytes: number; }

/** Read the current focus window line. */
export async function currentFocus(): Promise<string> {
  try {
    const out = await shellText("dumpsys window 2>/dev/null | grep mCurrentFocus");
    return out.trim() || "unknown";
  } catch { return "unknown"; }
}

/** Screencap the device to a png on the box (adbkit native framebuffer-free route). */
export async function screencap(file: string): Promise<Capture> {
  const dc = await deviceClient();
  const stream = await dc.shell(["screencap", "-p"]);
  const buf = await new Response(stream as BodyInit).arrayBuffer();
  await Bun.write(file, new Uint8Array(buf));
  return { file, bytes: buf.byteLength };
}

/**
 * Mirror ANY display (virtual/overlay included) WITHOUT touching focus.
 * READ-ONLY: screencap -d captures the given display's composition; it never
 * sends input and never changes which app is focused. Termius-doctrine-safe:
 * the human keeps typing, we watch display N.
 *
 * ID CONTRACT (verified 2026-11-02): `screencap -d` validates against
 * SURFACEFLINGER ids (dumpsys SurfaceFlinger --display-id), NOT DisplayManager
 * mDisplayId — main is 4619827555876906240, overlays get their own SF id.
 * Accept BOTH: logical ids resolve via the SF table. Fallback: Shizuku rish.
 */
async function sfDisplayIds(): Promise<Array<{ sfId: string; kind: string; name: string }>> {
  const out = await shellText("dumpsys SurfaceFlinger --display-id");
  const result: Array<{ sfId: string; kind: string; name: string }> = [];
  for (const m of out.matchAll(/Display (\d+) \(([^)]+)\):[^\n]*displayName="([^"]*)"/g)) {
    result.push({ sfId: m[1], kind: m[2].trim(), name: m[3] });
  }
  return result;
}

export async function mirrorDisplay(displayId: number | string, file: string): Promise<Capture & { displayId: string; via: string }> {
  // Resolve logical id (0, 1, ...) or passthrough SF id:
  const displays = await sfDisplayIds();
  let sfId: string | null = null;
  if (displays[Number(displayId)] && String(displayId) !== displayId) sfId = displays[Number(displayId)]?.sfId ?? null;
  else if (displays.some(d => d.sfId === String(displayId))) sfId = String(displayId);
  else if (displays.length === 1) sfId = displays[0].sfId;
  if (!sfId) {
    sfId = displays[Number(displayId)]?.sfId
      ?? displays.find(d => d.kind.includes("Virtual") && Number(displayId) > 0)?.sfId
      ?? displays[0]?.sfId
      ?? null;
  }
  if (!sfId) throw new Error(`no displays visible to SurfaceFlinger`);
  const dc = await deviceClient();
  const stream = await dc.shell(["screencap", "-d", sfId, "-p"]);
  const buf = Buffer.from(await new Response(stream as BodyInit).arrayBuffer());
  if (buf.byteLength > 100 && buf.subarray(1, 4).toString() === "PNG") {
    await Bun.write(file, buf);
    return { file, bytes: buf.byteLength, displayId: sfId, via: "screencap-d" };
  }
  // Fallback: Shizuku rish (same uid, different capture path validation)
  const r = Bun.spawnSync(["adb", "shell", "sh", "/data/local/tmp/rish", "-c",
    `screencap -d ${sfId} -p /data/local/tmp/.mosaic_mirror.png && cat /data/local/tmp/.mosaic_mirror.png`]);
  const rbuf = Buffer.from(r.stdout);
  if (rbuf.byteLength > 100 && rbuf.subarray(1, 4).toString() === "PNG") {
    await Bun.write(file, rbuf);
    return { file, bytes: rbuf.byteLength, displayId: sfId, via: "rish" };
  }
  throw new Error(`display ${displayId} (sf=${sfId}) not capturable: screencap+rish both failed`);
}

/** List displays WITH SurfaceFlinger capture ids (the valid screencap -d targets). */
export async function listDisplays(): Promise<Array<{ sfId: string; kind: string; name: string }>> {
  return sfDisplayIds();
}

/** Launch a URL via the VIEW intent. */
export async function openUrl(url: string, browser?: string): Promise<string> {
  const dc = await deviceClient();
  const opts = browser
    ? { wait: true, action: "android.intent.action.VIEW", data: url, package: browser }
    : { wait: true, action: "android.intent.action.VIEW", data: url };
  await dc.startActivity(opts);
  return "Starting: Intent";
}

/** Open a URL and capture once the browser owns the screen (settle-until-content). */
export async function openAndCapture(
  url: string,
  opts: { file?: string; browser?: string; timeoutMs?: number; restore?: boolean } = {},
): Promise<{ ok: boolean; file: string; bytes: number; settled: boolean; focus: string; restored?: boolean }> {
  const file = opts.file ?? `/tmp/flotilla-${Date.now()}.png`;
  const timeoutMs = opts.timeoutMs ?? 8000;
  const restore = opts.restore ?? false;

  const preFocus = restore ? await currentFocus() : null;
  const prePkg = restore ? /(?:\s)([A-Za-z0-9_.]+\/[A-Za-z0-9_.]+)/.exec(preFocus ?? "")?.[1]?.split("/")[0] ?? null : null;

  await openUrl(url, opts.browser);

  const t0 = Date.now();
  let paints = 0;
  while (Date.now() - t0 < timeoutMs) {
    const f = await currentFocus();
    if (isBrowserFocus(f)) paints++;
    if (paints >= 3) break;
    await Bun.sleep(400);
  }
  const settled = paints >= 3;
  const cap = await screencap(file);

  let restored = false;
  if (restore && prePkg) {
    const dc = await deviceClient();
    const cur = await currentFocus();
    if (!cur.includes(prePkg)) {
      const res = await dc.shell(["cmd", "package", "resolve-activity", "--brief", prePkg]);
      const act = (await shellText("cmd package resolve-activity --brief " + prePkg)).split("\n").map((l) => l.trim()).find((l) => l.startsWith(prePkg));
      if (act) await dc.startActivity({ wait: false, action: "android.intent.action.MAIN", data: undefined, package: prePkg, activity: act.replace(prePkg + "/", "") }).catch(() => null);
      restored = true;
    }
  }

  return { ok: true, file: cap.file, bytes: cap.bytes, settled, focus: await currentFocus(), restored };
}