// Play modes for the training course. Stroke play is described so it can be added
// later; only challenge (Hard) and run (Hardcore) are playable now.
export const MODES = {
  hard: {
    id: 'hard',
    name: 'Hard',
    blurb: 'One shot. Retry the hole.',
    kind: 'challenge',
    available: true,
  },
  hardcore: {
    id: 'hardcore',
    name: 'Hardcore',
    blurb: 'One shot. Miss ends the run.',
    kind: 'run',
    available: true,
  },
  normal: {
    id: 'normal',
    name: 'Normal',
    blurb: 'Coming soon',
    kind: 'stroke',
    available: false,
    par: 3,
    strokeCap: 6,
  },
};

export function modeById(id) {
  const m = MODES[id];
  return m && m.available ? m : MODES.hard;
}
