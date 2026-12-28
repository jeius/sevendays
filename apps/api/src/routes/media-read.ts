import { mediaReadParamSchema, mediaReadQuerySchema, mediaReadSchema } from '@sevendays/types';
import { Hono, type MiddlewareHandler } from 'hono';
import type { ApiEnv } from '../services/db.js';
import { notFound } from '../services/errors.js';
import { MEDIA_READ_CACHE_CONTROL } from '../services/media.js';
import { type MediaReadScope, serveMediaRead } from '../services/media-read.js';
import { validatedParam, validatedQuery } from '../services/validator.js';

const privateNoStore: MiddlewareHandler<ApiEnv> = async (c, next) => {
  await next();
  c.header('cache-control', MEDIA_READ_CACHE_CONTROL);
};

function invalidSelector(c: import('hono').Context<ApiEnv>, details: unknown) {
  return c.json({ error: 'Invalid request payload.', details }, 400);
}

function createMediaReadRoutes(scope: MediaReadScope) {
  return new Hono<ApiEnv>()
    .use('*', privateNoStore)
    .get('/site-logo', async (c) => {
      if (new URL(c.req.url).search !== '') {
        return c.json({ error: 'Invalid request payload.' }, 400);
      }
      const response = await serveMediaRead(c.get('db'), c.env, { kind: 'site-logo' }, scope);
      if (!response) return notFound(c, 'Media not found.');
      return response;
    })
    .get(
      '/:kind/:id',
      validatedParam(mediaReadParamSchema),
      validatedQuery(mediaReadQuerySchema),
      async (c) => {
        const { kind, id } = c.req.valid('param');
        const { width } = c.req.valid('query');
        const parsed = mediaReadSchema.safeParse({
          kind,
          id,
          ...(width !== undefined ? { width: Number(width) } : {}),
        });
        if (!parsed.success) {
          return invalidSelector(
            c,
            parsed.error.issues.map((issue) => ({ path: issue.path, message: issue.message }))
          );
        }
        const response = await serveMediaRead(c.get('db'), c.env, parsed.data, scope);
        if (!response) return notFound(c, 'Media not found.');
        return response;
      }
    );
}

export const mediaReadRoutes = createMediaReadRoutes('public');
export const adminMediaReadRoutes = createMediaReadRoutes('staff');
