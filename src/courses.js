// Playable courses, in unlock order. Training layouts live in course.js.
import { HOLES as trainingHoles } from './course.js';
import { HOLES as course2Holes } from './course2.js';
import { HOLES as course3Holes } from './course3.js';

export const HOLE_COUNT = 9;
export const COURSE_ORDER = ['training', 'course2', 'course3'];

export const COURSES = [
  {
    id: 'training',
    name: 'Training Course',
    blurb: 'The original nine. Open on both tracks.',
    holes: trainingHoles,
  },
  {
    id: 'course2',
    name: 'Course 2',
    blurb: 'Slopes, wind, and moving parts. Par 3s.',
    holes: course2Holes,
    requires: 'training',
  },
  {
    id: 'course3',
    name: 'Course 3',
    blurb: 'Turntables, a loop, and tighter lines.',
    holes: course3Holes,
    requires: 'course2',
  },
];

export function courseById(id) {
  return COURSES.find((c) => c.id === id) || COURSES[0];
}

export function buildCourseHole(courseId, n) {
  const c = courseById(courseId);
  const d = c.holes[n - 1]();
  d.id = n;
  d.course = c.id;
  return d;
}
