// The two playable courses. Training layouts live in course.js and are not edited here.
import { HOLES as trainingHoles } from './course.js';
import { HOLES as course2Holes } from './course2.js';

export const HOLE_COUNT = 9;

export const COURSES = [
  {
    id: 'training',
    name: 'Training Course',
    blurb: 'The original nine.',
    holes: trainingHoles,
  },
  {
    id: 'course2',
    name: 'Course 2',
    blurb: 'Slopes, wind, and moving parts. Par 3s.',
    holes: course2Holes,
    requires: 'training',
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
