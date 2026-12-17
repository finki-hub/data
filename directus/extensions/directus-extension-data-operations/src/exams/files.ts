import type { HookExtensionContext, OperationContext } from '@directus/types';

import type { ExamFileSource } from './import.js';

type FileContext = Pick<
  HookExtensionContext | OperationContext,
  'database' | 'getSchema' | 'services'
>;

// The schedule files through Directus's assets service, as the system
// (accountability null): the files are the public ones exam_sessions
// links, whatever storage location holds them.
export const examFiles =
  (context: FileContext): ExamFileSource =>
  async (file) => {
    const schema = await context.getSchema();
    const assets = new context.services.AssetsService({
      accountability: null,
      knex: context.database,
      schema,
    });
    const { stream } = await assets.getAsset(file);
    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
      chunks.push(
        Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array),
      );
    }
    return Buffer.concat(chunks);
  };
