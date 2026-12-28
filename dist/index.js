/**
 * `@email-validation/sveltekit`: check the email address of a SvelteKit form action (SvelteKit 2 and 3) with the
 * email-validation.org API before your code runs. Server only: use it in `+page.server.ts` (or any `$lib/server/`
 * module); the key comes from `EV_API_KEY` or the `apiKey` option.
 *
 * - `withEmailValidation(action, options)`: wraps a form action; a stopped address gets {@link emailFailure}
 *   (SvelteKit's `fail()` with status 422) and your action does not run;
 * - `createEmailCheck(options)` with `emailFailure(outcome)`: the same check inside your own action.
 */
import { fail } from '@sveltejs/kit';
import { createGuard } from './guard.js';
import { PACKAGE } from './version.js';
export { DEFAULT_MAX_BODY_BYTES } from './body.js';
export { API_ORIGINS, createEmailCheck, DEFAULT_API_TIMEOUT, DEFAULT_STOP_ON, DEFAULT_TIMEOUT_MS, describeOutcome, MESSAGES, NEVER_STOP_REASONS, STATUSES, STOPPABLE, UNAVAILABLE, } from './check.js';
export { stopResponse } from './guard.js';
export { PACKAGE, USER_AGENT, VERSION } from './version.js';
/**
 * The refusal for a stopped outcome: `fail(422, { ...extra, emailError })` (503 for `unavailable`, with
 * `failOpen: false`). `extra` is what else the form should get back, such as the values to fill in again (never the
 * password). Throws for an outcome that is not stopped (a programming error).
 */
export function emailFailure(outcome, { field = 'email', extra } = {}) {
    if (!outcome?.stop || !outcome.code || !outcome.message) {
        throw new TypeError(`${PACKAGE}: emailFailure takes a stopped outcome (outcome.stop is true).`);
    }
    const emailError = { field, code: outcome.code, message: outcome.message };
    return fail(outcome.verdict === 'unavailable' ? 503 : 422, { ...extra, emailError });
}
/**
 * Wraps a form action: `export const actions = { default: withEmailValidation(async (event, outcome) => { … }) }`.
 * A request with a checked method (default POST, which is what form actions get) is checked first, from a clone of
 * its body (your action still reads `request.formData()` as usual); a stopped one gets the refusal and your action
 * does not run. Every other request reaches your action unchanged, with the outcome as a second argument (`null` for
 * a method that is not checked).
 */
export function withEmailValidation(action, options = {}) {
    if (typeof action !== 'function')
        throw new TypeError(`${PACKAGE}: the action must be a function.`);
    if (options === null || typeof options !== 'object')
        throw new TypeError(`${PACKAGE}: options must be an object.`);
    const { onStop, ...rest } = options;
    if (onStop !== undefined && typeof onStop !== 'function') {
        throw new TypeError(`${PACKAGE}: onStop must be a function.`);
    }
    const guard = createGuard(rest);
    const field = typeof rest.field === 'string' ? rest.field : 'email';
    return async (event) => {
        const request = event?.request;
        if (!(request instanceof Request))
            throw new TypeError(`${PACKAGE}: the action was called without a request.`);
        if (!guard.covers(request))
            return (await action(event, null));
        const outcome = await guard.inspect(request);
        if (outcome.stop) {
            const answered = onStop ? await onStop(outcome, event) : undefined;
            return answered === undefined ? emailFailure(outcome, { field }) : answered;
        }
        return (await action(event, outcome));
    };
}
