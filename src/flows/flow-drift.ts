import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';

import type { DirectusRequest } from '../directus-request.js';
import type { FlowTemplate, OperationTemplate } from './flow-template.js';

// Setup installs a Flow once and never changes it again, so a template
// changed since reaches an installed Flow only by hand. This names what
// differs: a change that was not carried over, or an edit made in Studio.

const operationKeys = [
  'key',
  'name',
  'options',
  'reject',
  'resolve',
  'type',
] as const satisfies ReadonlyArray<keyof OperationTemplate>;

const flowKeys = [
  'description',
  'name',
  'options',
  'trigger',
] as const satisfies ReadonlyArray<keyof FlowTemplate>;

const installedFlows = z.array(
  z.object({
    description: z.string().nullable(),
    id: z.string(),
    name: z.string(),
    operation: z.string().nullable(),
    operations: z.array(
      z.object({
        id: z.string(),
        key: z.string(),
        name: z.string().nullable(),
        options: z.unknown(),
        reject: z.string().nullable(),
        resolve: z.string().nullable(),
        type: z.string(),
      }),
    ),
    options: z.unknown(),
    trigger: z.string().nullable(),
  }),
);

type InstalledFlow = z.infer<typeof installedFlows>[number];

const path = `/flows?limit=-1&fields=${[
  'id',
  'operation',
  ...flowKeys,
  'operations.id',
  ...operationKeys.map((key) => `operations.${key}`),
].join(',')}`;

// JSON as Directus stores it: no undefined values. No options read as
// null or an empty object.
const stored = (value: unknown): unknown =>
  // eslint-disable-next-line unicorn/prefer-structured-clone -- drops undefined, as the request did
  JSON.parse(JSON.stringify(value ?? {}));

const differs = (left: unknown, right: unknown): boolean =>
  !isDeepStrictEqual(stored(left), stored(right));

// The parts of an installed Flow that differ from its template: its own
// fields, and "step <key>" with the fields of a step, or whether the step
// is missing or added. The order of keys and a step's place on the canvas
// do not count.
const differencesOf = (
  template: FlowTemplate,
  installed: InstalledFlow,
): string[] => {
  const found: string[] = flowKeys.filter((key) =>
    differs(template[key], installed[key]),
  );
  if (template.entry !== installed.operation) {
    found.push('entry');
  }
  const steps = new Map(installed.operations.map((step) => [step.id, step]));
  for (const step of template.operations) {
    const present = steps.get(step.id);
    steps.delete(step.id);
    if (present === undefined) {
      found.push(`step ${step.key} missing`);
      continue;
    }
    const fields = operationKeys.filter((key) =>
      differs(step[key], present[key]),
    );
    if (fields.length > 0) {
      found.push(`step ${step.key} (${fields.join(', ')})`);
    }
  }
  return [
    ...found,
    ...steps.values().map(({ key }) => `step ${key} not in the template`),
  ];
};

// Every installed template Flow that differs from its template, with what
// differs. Only reads.
export const outdatedFlows = async (
  request: DirectusRequest,
  templates: readonly FlowTemplate[],
): Promise<string[]> => {
  const installed = new Map(
    installedFlows
      .parse(await request(path))
      .map((flow) => [flow.id, flow] as const),
  );
  return templates.flatMap((template) => {
    const flow = installed.get(template.id);
    const differences = flow === undefined ? [] : differencesOf(template, flow);
    return differences.length === 0
      ? []
      : [`${template.name}: ${differences.join('; ')}`];
  });
};
