import { defineEndpoint } from '@directus/extensions-sdk';

import { errorBody, forwardError } from './endpoint-errors.js';
import {
  examScheduleFolder,
  sessionLinks,
  type SessionRow,
} from './exams/links.js';

// GET /exam-sessions: every exam session with its canonical link and the
// name of its schedule file;
// GET /exam-sessions/<slug>: a redirect to the session's schedule file as
// it is now (exams/links.ts). Anyone may read both: they select only the
// session names and the public schedule files.

export const examSessionsEndpointId = 'exam-sessions';

const trailingSlash = /\/$/u;
const cacheHeader = 'public, max-age=300';

export default defineEndpoint({
  handler: (router, { database, env, getSchema, services }) => {
    const configuredUrl = env['PUBLIC_URL'];
    const publicUrl =
      typeof configuredUrl === 'string'
        ? configuredUrl.replace(trailingSlash, '')
        : '';

    // As the system (accountability null): the read names its fields and
    // keeps to the public folder, as the public policy does.
    const readLinks = async () => {
      const schema = await getSchema({ database });
      const items = new services.ItemsService('exam_sessions', {
        accountability: null,
        knex: database,
        schema,
      });
      const rows = (await items.readByQuery(
        {
          fields: ['id', 'name', 'file.id', 'file.filename_download'],
          filter: { file: { folder: { name: { _eq: examScheduleFolder } } } },
          limit: -1,
        },
        { emitEvents: false },
      )) as SessionRow[];
      return sessionLinks(rows);
    };

    router.get('/', async (_request, response, next) => {
      try {
        const links = await readLinks();
        response.setHeader('Cache-Control', cacheHeader);
        response.json(
          Array.from(links.values(), ({ filename, name, slug }) => ({
            filename,
            link: `/${examSessionsEndpointId}/${slug}`,
            name,
            slug,
          })),
        );
      } catch (error) {
        forwardError(next, error);
      }
    });

    router.get('/:slug', async (request, response, next) => {
      try {
        const links = await readLinks();
        const link = links.get(request.params.slug.toLowerCase());
        if (link === undefined) {
          response
            .status(404)
            .json(errorBody('ROUTE_NOT_FOUND', 'No such exam session.'));
          return;
        }
        // Temporary: the session keeps its link when its file changes.
        response.setHeader('Cache-Control', cacheHeader);
        response.redirect(302, `${publicUrl}${link.asset}`);
      } catch (error) {
        forwardError(next, error);
      }
    });
  },
  id: examSessionsEndpointId,
});
