import { saveHomeReelSchema } from '@sevendays/types';
import { Hono } from 'hono';
import { logAdminMutation } from '../observability/events.js';
import { auditActor } from '../services/audit.js';
import type { ApiEnv } from '../services/db.js';
import { badRequest } from '../services/errors.js';
import { readAdminHomeReel, saveHomeReel } from '../services/home-reel.js';
import { validatedJson } from '../services/validator.js';

// The staff homepage-reel routes (#380, mixed uploads #382) behind the
// admin root's one requireSession (401 structurally precedes the PUT
// validator, the site-settings posture). The save line carries entityId
// null: the collection is family-grain on the wire, like the order PUTs.
// Both committed cleanup outcomes answer 200 here, so the mutation line
// below (and the read-cache eviction keyed on it) follows publication
// either way.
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
    logAdminMutation(c, { entity: 'home-reel', entityId: null });
    return c.json(result.row);
  });
