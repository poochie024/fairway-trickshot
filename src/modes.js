// Play modes. They apply to every course.
export const MODES = {
  hard: {
    id: 'hard',
    name: 'Retry',
    blurb: 'Miss and try the hole again.',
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
    name: 'Par 3',
    blurb: 'Stroke play. Gather as you go.',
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
