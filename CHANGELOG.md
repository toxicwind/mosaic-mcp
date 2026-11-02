# Changelog

Auto-backfilled from git history 2026-11-02 (real commits only).

## 2026-11-02
- feat: safeWmOp wired into all desktop tools (rate-limit + typing-defer — no more keyboard blinking/rescroll wh (3d8e445)
- feat: wmGate rate-limit (800ms) + imeIsServed typing-defer + safeWmOp gate — keyboard-stutter/blinking/rescrol (74bcdec)
- feat: keyboard-safe batching (buildShellBatch — one WM transaction per display op; focus-vacancy diagnosis 202 (4252922)
- feat: Android 17 desktop-mode first-class — mosaic_desktop_ensure/open_app/teardown/windowing/desks (desks API (8666c05)
- feat: full flotilla integration — font (pixel_floaty was silently broken), tests (43), bin/mosaic CLI; test 14 (b4b1132)
- feat: pure mosaic identity — mosaic_overlay/mosaic_overlay_app tools, all flotilla language purged (14 refs →  (714638a)
- feat: flotilla_float_app — float any app component freeform (BlackDex proven: taskId 51834, keyboard-surviving (b7869f1)
- feat: mosaic-mcp v2.1 — mirror any display read-only (SF-id contract, rish fallback) + input guard (MOSAIC_ALL (c5d2c68)
