import 'reflect-metadata';
import type { StepKnowledge, UserRole } from '@guidelens/shared';
import { PasswordHasher } from '@nestjs/authentication';
import { DataSource, type EntityManager } from 'typeorm';
import { buildDataSourceOptions } from '../database.options.js';
import { User } from '../../users/user.entity.js';
import { Task } from '../../tasks/task.entity.js';
import { TaskStep } from '../../tasks/task-step.entity.js';
import { TaskVersion } from '../../tasks/task-version.entity.js';
import { toSnapshotStep } from '../../tasks/tasks.mapper.js';

/**
 * Idempotent dev/test seed: safe to run many times.
 * Demo users all share SEED_USER_PASSWORD (set in .env.development / .env.test).
 */
const DEMO_USERS: Array<{ email: string; fullName: string; role: UserRole }> = [
  { email: 'admin@guidelens.local', fullName: 'Demo Admin', role: 'admin' },
  { email: 'instructor@guidelens.local', fullName: 'Demo Instructor', role: 'instructor' },
  { email: 'intern@guidelens.local', fullName: 'Demo Intern', role: 'intern' },
];

/** Every step has a mandatory, camera-checkable criterion (the publish rule) for the verification demo. */
type DemoStep = { title: string; instruction: string; expectedResult: string } & Omit<
  StepKnowledge,
  'referencePage' | 'dependsOn'
>;

const DEMO_TASK: { title: string; description: string; steps: DemoStep[] } = {
  title: 'Remove and refit a car wheel',
  description:
    'Safely remove a road wheel and fit it back, as you would for a tyre change. Practice on the training car only.',
  steps: [
    {
      title: 'Secure the car',
      instruction:
        'Park on level ground, apply the hand brake and put wheel chocks behind the opposite wheel.',
      expectedResult: 'Hand brake on and chocks visible behind the opposite wheel.',
      requiredTools: ['Wheel chocks'],
      requiredObjects: [],
      verificationCriteria: [
        { id: 'c1', type: 'position', condition: 'A wheel chock is wedged against the tyre of the opposite wheel', mandatory: true },
        { id: 'c2', type: 'outcome', condition: 'The car stands on flat, level ground', mandatory: false },
      ],
      manualChecks: ['The hand brake is fully on', 'The engine is off and the car is in gear (manual) or in Park (automatic)'],
      commonMistakes: ['Chocking a wheel on the same side as the wheel being removed', 'Working on a slope or soft ground'],
    },
    {
      title: 'Loosen the wheel nuts',
      instruction:
        'With the wheel still on the ground, loosen each wheel nut half a turn anticlockwise using the wheel brace. Do not remove them yet.',
      expectedResult: 'All nuts still in place, each loosened half a turn.',
      requiredTools: ['Wheel brace'],
      requiredObjects: ['Wheel nuts'],
      verificationCriteria: [
        { id: 'c1', type: 'outcome', condition: 'All wheel nuts are still on the studs', mandatory: true },
        { id: 'c2', type: 'position', condition: 'The tyre is still touching the ground', mandatory: true },
      ],
      manualChecks: ['Each nut was turned about half a turn anticlockwise and is no longer tight'],
      commonMistakes: ['Loosening the nuts after jacking, so the wheel spins', 'Removing the nuts completely at this stage'],
    },
    {
      title: 'Jack up the car',
      instruction:
        'Place the jack at the marked jacking point next to the wheel and raise the car until the tyre is about 3 cm off the ground.',
      expectedResult: 'Jack at the jacking point; tyre clear of the ground.',
      requiredTools: ['Jack'],
      requiredObjects: [],
      verificationCriteria: [
        { id: 'c1', type: 'position', condition: 'The jack head is under the marked jacking point next to the wheel', mandatory: true },
        { id: 'c2', type: 'outcome', condition: 'There is a visible gap between the tyre and the ground', mandatory: true },
      ],
      manualChecks: ['The jack stands upright on firm ground', 'Nobody is under the car'],
      commonMistakes: ['Jacking under the plastic sill or a suspension arm instead of the jacking point', 'Raising the car much higher than needed'],
    },
    {
      title: 'Remove the wheel',
      instruction:
        'Remove the nuts in a star pattern, keep them in a tray, then pull the wheel straight towards you.',
      expectedResult: 'Wheel off; hub and studs visible; nuts in the tray.',
      requiredTools: ['Wheel brace'],
      requiredObjects: ['Wheel nuts', 'Parts tray'],
      verificationCriteria: [
        { id: 'c1', type: 'outcome', condition: 'The wheel is off the hub', mandatory: true },
        { id: 'c2', type: 'position', condition: 'Every removed wheel nut is in the tray', mandatory: true },
        { id: 'c3', type: 'outcome', condition: 'The wheel studs on the hub are visible', mandatory: false },
      ],
      manualChecks: ['The car is still steady on the jack'],
      commonMistakes: ['Leaving nuts on the ground where they get lost or dirty', 'Leaving the wheel standing upright where it can roll'],
    },
    {
      title: 'Refit and tighten',
      instruction:
        'Fit the wheel, hand-tighten the nuts in a star pattern, lower the car, then tighten fully in a star pattern.',
      expectedResult: 'Car back on the ground; all nuts tight.',
      requiredTools: ['Wheel brace'],
      requiredObjects: ['Wheel nuts'],
      verificationCriteria: [
        { id: 'c1', type: 'outcome', condition: 'The wheel is mounted on the hub', mandatory: true },
        { id: 'c2', type: 'quantity', condition: 'Every stud has a wheel nut on it', mandatory: true },
        { id: 'c3', type: 'position', condition: 'The tyre is back on the ground and the jack is removed', mandatory: true },
      ],
      manualChecks: ['All nuts were tightened fully in a star pattern (to the specified torque if a torque wrench is available)'],
      commonMistakes: ['Fully tightening the nuts while the car is still raised', 'Fitting a nut the wrong way round'],
    },
  ],
};

/**
 * Databases seeded before the demo steps had criteria: copy the criteria onto steps that still
 * match the demo (same title, none yet) and, if published, publish them as a new version.
 * Running attempts stay on their pinned version.
 */
async function addDemoKnowledge(tx: EntityManager, task: Task): Promise<boolean> {
  const steps = tx.getRepository(TaskStep);
  const current = await steps.find({ where: { taskId: task.id }, order: { position: 'ASC' } });
  let changed = false;
  for (const step of current) {
    const demo = DEMO_TASK.steps.find((s) => s.title === step.title);
    if (!demo || (step.verificationCriteria ?? []).length > 0) continue;
    await steps.update({ id: step.id }, {
      requiredTools: demo.requiredTools,
      requiredObjects: demo.requiredObjects,
      verificationCriteria: demo.verificationCriteria,
      manualChecks: demo.manualChecks,
      commonMistakes: demo.commonMistakes,
    });
    changed = true;
  }
  if (!changed || task.status !== 'published') return changed;

  const fresh = await steps.find({ where: { taskId: task.id }, relations: { media: { media: true } }, order: { position: 'ASC' } });
  const last = await tx.getRepository(TaskVersion).maximum('version', { taskId: task.id });
  await tx.insert(TaskVersion, {
    taskId: task.id,
    version: (last ?? 0) + 1,
    title: task.title,
    description: task.description,
    steps: fresh.map(toSnapshotStep),
    publishedById: task.createdById,
    publishedAt: new Date(),
  });
  return true;
}

async function seed() {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_PROD_SEED !== 'true') {
    throw new Error('Refusing to seed production. Set ALLOW_PROD_SEED=true to override.');
  }
  const password = process.env.SEED_USER_PASSWORD;
  if (!password || password.length < 8) {
    throw new Error('Set SEED_USER_PASSWORD (at least 8 characters) to seed demo users.');
  }

  const dataSource = await new DataSource(buildDataSourceOptions()).initialize();
  try {
    const passwordHash = await new PasswordHasher().hash(password);

    await dataSource.transaction(async (tx) => {
      const users = tx.getRepository(User);
      await users.upsert(
        DEMO_USERS.map((u) => ({ ...u, passwordHash })),
        ['email'],
      );
      console.log(`Seeded ${DEMO_USERS.length} users`);

      const instructor = await users.findOneByOrFail({ email: 'instructor@guidelens.local' });
      const tasks = tx.getRepository(Task);
      const existing = await tasks.findOneBy({ title: DEMO_TASK.title, createdById: instructor.id });
      if (existing) {
        const upgraded = await addDemoKnowledge(tx, existing);
        console.log(upgraded ? 'Demo task: verification criteria added (new version published)' : 'Demo task already present');
        return;
      }
      const task = await tasks.save(
        tasks.create({
          title: DEMO_TASK.title,
          description: DEMO_TASK.description,
          status: 'published',
          publishedAt: new Date(),
          createdById: instructor.id,
        }),
      );
      const steps = tx.getRepository(TaskStep);
      const saved = await steps.save(
        DEMO_TASK.steps.map((s, i) => steps.create({ ...s, taskId: task.id, position: i + 1 })),
      );
      // Published = has a version (attempts are pinned to it), as TasksService.publish does.
      await tx.insert(TaskVersion, {
        taskId: task.id,
        version: 1,
        title: task.title,
        description: task.description,
        steps: saved.map(toSnapshotStep),
        publishedById: instructor.id,
        publishedAt: task.publishedAt!,
      });
      console.log(`Seeded demo task with ${DEMO_TASK.steps.length} steps`);
    });
  } finally {
    await dataSource.destroy();
  }
}

await seed();
