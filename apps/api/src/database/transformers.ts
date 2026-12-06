import type { ValueTransformer } from 'typeorm';

/** Postgres bigint/numeric come back as strings; expose them as numbers. */
export const numericTransformer: ValueTransformer = {
  to: (value?: number | null) => value,
  from: (value?: string | null) => (value === null || value === undefined ? value : Number(value)),
};
