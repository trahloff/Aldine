import type { FastifyInstance } from 'fastify';

/**
 * Bodies a browser can send cross-site without a CORS preflight: a plain
 * HTML <form> posts text/plain, multipart/form-data and
 * application/x-www-form-urlencoded. The /api routes take JSON only, so a
 * form cannot reach them with a body the route reads; the two routes that
 * take a form body each check their own request (the ZIP import needs a
 * signed-in session, the sign-up note a token from its page).
 */
const FORM_BODY_ROUTES: Record<string, RegExp> = {
  'POST /api/projects/import': /^multipart\/form-data\s*(;|$)/i,
  'POST /api/auth/signup-note': /^application\/x-www-form-urlencoded\s*(;|$)/i,
};
const JSON_TYPE = /^application\/json\s*(;|$)/i;
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Whether a request to `route` with `contentType` must be refused as not JSON.
 *  A request without a body type passes: the route then reads no body. */
export function refusedBodyType(method: string, route: string | undefined, contentType: string | undefined): boolean {
  if (SAFE_METHODS.has(method) || !contentType || !route?.startsWith('/api/')) return false;
  if (JSON_TYPE.test(contentType)) return false;
  const form = FORM_BODY_ROUTES[`${method} ${route}`];
  return !(form && form.test(contentType));
}

/** Hooks every request passes before any route runs. */
export function registerRequestGuards(app: FastifyInstance): void {
  app.addHook('onRequest', async (req, reply) => {
    if (refusedBodyType(req.method, req.routeOptions.url, req.headers['content-type'])) {
      return reply.code(415).send({ error: 'Send the request body as JSON (content-type: application/json)' });
    }
  });
}
