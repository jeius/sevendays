import { saveHomeReelSchema } from '@sevendays/types';
import { Hono } from 'hono';
import { logAdminMutation } from '../observability/events.js';
import { auditActor } from '../services/audit.js';
import type { ApiEnv } from '../services/db.js';
import { badRequest } from '../services/errors.js';
import { readAdminHomeReel, saveHomeReel } from '../services/home-reel.js';
import { evictCachedReads } from '../services/read-cache.js';
import { validatedJson } from '../services/validator.js';

// The staff homepage-reel routes (#380, mixed uploads #382) behind the
// admin root's one requireSession (401 structurally precedes the PUT
// validator, the site-settings posture). The save line carries entityId
// null: the collection is family-grain on the wire, like the order PUTs.
// Both committed cleanup outcomes answer 200 here, so the mutation line
// below (and the read-cache eviction keyed on it) follows publication
// either way. Retirement itself is bounded inside the service; the
// verdict rides the response only after the log + eviction above.
export const adminHomeReel = new Hono<ApiEnv>()
  .get('/', async (c) => {
    return c.json(await readAdminHomeReel(c.get('db'), c.env));
  })
  .put('/', validatedJson(saveHomeReelSchema), async (c) => {
    const result = await saveHomeReel(
      c.get('db'),
      c.env,
      auditActor(c),
      c.req.valid('json'),
      c.get('logger')
    );
    if (!result.ok) {
      return badRequest(c, result.message, result.details);
    }
    // Publication is committed: log the mutation and request the public
    // reel eviction BEFORE awaiting the bounded post-commit retirement,
    // so a slow bucket delete cannot delay either (#382 review
    // Important 4). The eviction middleware re-requests the same eviction
    // after this 200 lands; eviction is idempotent.
    logAdminMutation(c, { entity: 'home-reel', entityId: null });
    await evictCachedReads(c.get('db'), ['home-reel'], c.env.ENVIRONMENT);
    const photoCleanup = await result.cleanup;
    return c.json({ ...result.row, photoCleanup });
  });
