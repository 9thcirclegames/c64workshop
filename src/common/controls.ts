// controls - the control hints shown under the emulator ("←↑↓→ Joystick,
// Space Button"), per root platform. The IDE and the VS Code emulator panel
// both render them; platforms missing here fall back to hints generated from
// their key map (describeControls in emu.ts).

export interface ControlHint {
  /** each entry is drawn as one key cap; "\n" breaks lines inside a cap */
  keys: string[];
  action: string;
}

const ARROWS = '←↑↓→';

const JOYSTICK_SPACE: ControlHint[] = [
  { keys: [ARROWS], action: 'Joystick' },
  { keys: ['Space'], action: 'Button' },
];

/** Keyed by getRootBasePlatform(platform id). */
export const PLATFORM_CONTROLS: { [platform: string]: ControlHint[] } = {
  c64: JOYSTICK_SPACE,
};

/** One line of plain text: "←↑↓→ Joystick · Space Button". */
export function controlsText(hints: ControlHint[]): string {
  return (hints || []).map(h => h.keys.map(k => k.replace(/\n/g, ' ')).join(' ') + ' ' + h.action).join(' · ');
}
