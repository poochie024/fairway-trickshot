// Play modes. They apply to every course.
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
    blurb: 'Par 3. Up to 6 strokes.',
    kind: 'stroke',
    available: true,
    par: 3,
    strokeCap: 6,
  },
};

export function modeById(id) {
  const m = MODES[id];
  return m && m.available ? m : MODES.hard;
}

export const STROKE_CAP = 6;
export const PAR = 3;

export function scoreName(strokes) {
  return ['', 'Ace', 'Birdie', 'Par', 'Bogey', 'Double bogey', 'Triple bogey'][strokes] || `${strokes}`;
}
