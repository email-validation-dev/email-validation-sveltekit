/**
 * The request-level helper on web-standard `Request` and `Response` only: it reads the address from a clone of the
 * body, checks it, and says whether the request stops (the framework file turns that into its own answer). The same in
 * each of our framework packages that gets a web `Request`.
 */
import { bodySettings, emailFromRequest } from './body.js';
import { createChecker } from './check.js';
import { PACKAGE } from './version.js';
/**
 * The default refusal: HTTP 422 (503 for `unavailable`, with `failOpen: false`), `Cache-Control: no-store`, as JSON
 * `{"error":{"code","message","status"}}` when the request sent or accepts JSON, else the message as plain text.
 * For the code `email_refused` that `status` is null.
 */
export function stopResponse(outcome, request) {
    const httpStatus = outcome.verdict === 'unavailable' ? 503 : 422;
    // refused only for its action: the answer does not say `valid`, which would tell a stranger what we know of the address
    const status = outcome.verdict === 'refused' ? null : outcome.status;
    const wantsJson = /\bjson\b/i.test(request.headers.get('content-type') ?? '') ||
        /application\/json/i.test(request.headers.get('accept') ?? '');
    const headers = { 'Cache-Control': 'no-store' };
    if (wantsJson) {
        return Response.json({ error: { code: outcome.code, message: outcome.message, status } }, { status: httpStatus, headers });
    }
    return new Response(outcome.message, {
        status: httpStatus,
        headers: { ...headers, 'Content-Type': 'text/plain; charset=utf-8' },
    });
}
export function createGuard(options = {}) {
    if (options === null || typeof options !== 'object') {
        throw new TypeError(`${PACKAGE}: options must be an object.`);
    }
    const checker = createChecker(options);
    const body = bodySettings(options);
    const { methods, onStop } = options;
    if (methods !== undefined && (!Array.isArray(methods) || methods.some((m) => typeof m !== 'string' || m === ''))) {
        throw new TypeError(`${PACKAGE}: methods must be an array of HTTP methods.`);
    }
    if (onStop !== undefined && typeof onStop !== 'function') {
        throw new TypeError(`${PACKAGE}: onStop must be a function.`);
    }
    const checked = new Set((methods ?? ['POST']).map((m) => m.toUpperCase()));
    async function decide(request) {
        let found;
        try {
            found = await emailFromRequest(request, body);
        }
        catch {
            return checker.skipped('unexpected_error');
        }
        if ('skip' in found)
            return checker.skipped(found.skip);
        return checker.check(found.email);
    }
    return {
        covers: (request) => checked.has(request.method.toUpperCase()),
        async inspect(request) {
            const outcome = await decide(request);
            checker.report(outcome);
            return outcome;
        },
        async refuse(outcome, request) {
            // An onStop that answers nothing (a missing `return`) still refuses, with the default refusal.
            const answered = onStop ? await onStop(outcome, request) : undefined;
            return answered ?? stopResponse(outcome, request);
        },
    };
}
