import { describe, expect, it } from "bun:test";
import {
  buildCreateOverlay, buildDestroyOverlays, parseDisplayIds, parseSfDisplays,
  buildDesktopLaunch, ensureOverlayDisplay, OVERLAY_SPEC,
} from "../mcp/desktop.ts";

describe("desktop-mode first-class", () => {
  it("1. builds the overlay create command with the default spec", () => {
    expect(buildCreateOverlay()).toBe(`settings put global overlay_display_devices '${OVERLAY_SPEC}'`);
  });

  it("2. builds the destroy command emptying the setting", () => {
    expect(buildDestroyOverlays()).toBe("settings put global overlay_display_devices ''");
  });

  it("3. parses DisplayManager ids excluding main 0", () => {
    const dump = [
      "mDisplayId=0",
      "mDisplayId=4",
      "mDisplayId=0",
      "mDisplayId=7",
    ].join("\n");
    expect(parseDisplayIds(dump)).toEqual([4, 7]);
  });

  it("4. parses SurfaceFlinger display table", () => {
    const sf = `Display 4619827555876906240 (HWC display 0): port=0 pnpId=GGL screenPartStatus=ORIGINAL displayName="KM4-A0C-00"
Display 11529215047864448343 (Virtual display): displayName="Overlay #1" uniqueId=""`;
    const d = parseSfDisplays(sf);
    expect(d.length).toBe(2);
    expect(d[0].kind).toContain("HWC");
    expect(d[1].name).toBe("Overlay #1");
  });

  it("5. desktop launch targets the display with NEW_TASK (no windowingMode pin — desktop decorates)", () => {
    const cmd = buildDesktopLaunch({ pkg: "org.mozilla.fenix", url: "http://x", displayId: 4 });
    expect(cmd).toContain("--display 4");
    expect(cmd).toContain("0x18000000");
    expect(cmd).not.toContain("windowingMode");
  });

  it("6. ensureOverlayDisplay reuses the live overlay (no create call)", async () => {
    const calls: string[] = [];
    const fake = async (cmd: string) => {
      calls.push(cmd);
      return cmd === "dumpsys display" ? "mDisplayId=0\nmDisplayId=4" : "ok";
    };
    const id = await ensureOverlayDisplay(fake);
    expect(id).toBe(4);
    expect(calls.filter(c => c.startsWith("settings put")).length).toBe(0);
  });

  it("7. ensureOverlayDisplay creates when absent and settles", async () => {
    let n = 0;
    const fake = async (cmd: string) => {
      calls2.push(cmd);
      if (cmd === "dumpsys display") return ++n >= 2 ? "mDisplayId=0\nmDisplayId=2" : "mDisplayId=0";
      return "ok";
    };
    const calls2: string[] = [];
    const id = await ensureOverlayDisplay(fake);
    expect(id).toBe(2);
    expect(calls2.some(c => c.includes("overlay_display_devices"))).toBe(true);
  });
});
