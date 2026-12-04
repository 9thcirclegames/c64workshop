# C64 Learning Panels

The **C64 Panels** window (toolbar button in the dedicated *C64* group) is a suite of
read-only views that decode the live C64 state for learning: memory & banking, raster &
timing, sprites, screen/charset/bitmap, SID, CIA & interrupts, and watchpoints.

All panels read from one typed snapshot (`C64StateProvider`) and follow the timeline
cursor: step back in the emulator and every panel shows that past moment. Addresses are
clickable (they open the Memory Browser), and PCs open the source line.

## Learning Panels vs Probes

The two tool families answer different questions:

| | **C64 Panels** (C64 group) | **Probes** (Probes menu) |
|---|---|---|
| Question | "What is the machine state right now, decoded?" | "What happened, event by event?" |
| Content | Registers decoded and explained ($D011 = screen on, 25 rows...), memory maps, sprite boxes | Raw traces: memory heat map, probe log, scanline I/O, call graph, execution heat |
| Use | Learn how the hardware works, follow the timeline | Profile and debug: find who wrote here, which line is hot |

"Highlight Executed Lines" (under Probes) is a profiler: it colors each source line by
how much CPU time it used in the recent recorded frames.

## Notes

- On the Chips C64 (`c64`) the full timeline is available: opening the panels starts the
  recording, so watchpoints and "find the last write" work.
- On VirtualC64 (`c64.vc64`) the panels read registers through the CPU bus (peek), the
  raster position is derived from the CPU cycle counter, and the timeline/rewind works
  at frame granularity (native core snapshots). Not available there: the bus trace
  (watchpoints, event logs, per-frame IRQ/DMA bars) and the chip internals / CPU
  registers, which the WASM shim does not expose.
- Language: Settings → Editor → Interface → Language / Lingua (English/Italiano).
