import 'reflect-metadata';
import type { UserRole } from '@guidelens/shared';
import { PasswordHasher } from '@nestjs/authentication';
import { DataSource } from 'typeorm';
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

const DEMO_TASK = {
  title: 'Remove and refit a car wheel',
  description:
    'Safely remove a road wheel and fit it back, as you would for a tyre change. Practice on the training car only.',
  steps: [
    {
      title: 'Secure the car',
      instruction:
        'Park on level ground, apply the hand brake and put wheel chocks behind the opposite wheel.',
      expectedResult: 'Hand brake on and chocks visible behind the opposite wheel.',
    },
    {
      title: 'Loosen the wheel nuts',
      instruction:
        'With the wheel still on the ground, loosen each wheel nut half a turn anticlockwise using the wheel brace. Do not remove them yet.',
      expectedResult: 'All nuts still in place, each loosened half a turn.',
    },
    {
      title: 'Jack up the car',
      instruction:
        'Place the jack at the marked jacking point next to the wheel and raise the car until the tyre is about 3 cm off the ground.',
      expectedResult: 'Jack at the jacking point; tyre clear of the ground.',
    },
    {
      title: 'Remove the wheel',
      instruction:
        'Remove the nuts in a star pattern, keep them in a tray, then pull the wheel straight towards you.',
      expectedResult: 'Wheel off; hub and studs visible; nuts in the tray.',
    },
    {
      title: 'Refit and tighten',
      instruction:
        'Fit the wheel, hand-tighten the nuts in a star pattern, lower the car, then tighten fully in a star pattern.',
      expectedResult: 'Car back on the ground; all nuts tight.',
    },
  ],
};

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
        console.log('Demo task already present');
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
