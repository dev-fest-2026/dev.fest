// EXPERIMENT: the evaluation step (shared by eval-live.mjs and eval-observe.mjs).
// The finger test as ONE step with a criterion per finger, so states can be scored per frame.
const FINGERS = ['thumb', 'index finger', 'middle finger', 'ring finger', 'little finger'];
export const STEP = {
  id: 'eval-step',
  title: 'Raise the fingers one at a time',
  instruction: 'Starting from a closed fist facing the camera, raise the thumb, then the index, middle, ring and little finger, one at a time.',
  expectedResult: 'An open hand with all five fingers raised.',
  requiredObjects: ['hand'],
  criteria: FINGERS.map((f, i) => ({ id: `c${i + 1}`, condition: `The ${f} is raised.`, mandatory: true })),
  commonMistakes: [{ id: 'm1', text: 'A finger is raised out of order (before the fingers that come earlier).' }],
  previousStep: null,
  nextStep: null,
};
