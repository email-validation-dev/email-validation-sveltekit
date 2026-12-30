import type { EmailCheckOutcome } from './check.ts';
import { type GuardOptions } from './guard.ts';
export { type BodyOptions, DEFAULT_MAX_BODY_BYTES, type ParsedBody } from './body.ts';
export { type Action, API_ORIGINS, createEmailCheck, DEFAULT_API_TIMEOUT, DEFAULT_STOP_ON, DEFAULT_TIMEOUT_MS, describeOutcome, type EmailCheckOptions, type EmailCheckOutcome, type FetchFn, MESSAGES, NEVER_STOP_REASONS, type Region, STATUSES, STOPPABLE, type Status, type StoppableStatus, UNAVAILABLE, type Unchecked, type Verdict, } from './check.ts';
export { stopResponse } from './guard.ts';
export { PACKAGE, USER_AGENT, VERSION } from './version.ts';
/** What the page's `form` prop holds after a refusal: `form?.emailError?.message`. */
export interface EmailError {
    /** The form field that holds the address (the `field` option when it is a name, else `email`). */
    field: string;
    /** `email_invalid`, `email_disposable`, `email_refused`, `email_catch_all`, `email_unknown` or `email_unavailable`. */
    code: string;
    /** The sentence for the person (yours from `messages`, else the package's). */
    message: string;
}
/**
 * The refusal for a stopped outcome: `fail(422, { ...extra, emailError })` (503 for `unavailable`, with
 * `failOpen: false`). `extra` is what else the form should get back, such as the values to fill in again (never the
 * password). Throws for an outcome that is not stopped (a programming error).
 */
export declare function emailFailure<T extends Record<string, unknown> = Record<never, never>>(outcome: EmailCheckOutcome, { field, extra }?: {
    field?: string;
    extra?: T;
}): import("@sveltejs/kit").ActionFailure<T & {
    emailError: EmailError;
}>;
/** The part of SvelteKit's `RequestEvent` that is read: only `request`. */
export interface RequestEventLike {
    request: Request;
}
export interface ActionGuardOptions<E extends RequestEventLike = RequestEventLike, S = never> extends Omit<GuardOptions, 'onStop'> {
    /**
     * Your own answer to a stopped address instead of {@link emailFailure}: return `fail(…)`, or throw `redirect(…)`.
     * Returning nothing (`undefined`) falls back to {@link emailFailure}.
     */
    onStop?: (outcome: EmailCheckOutcome, event: E) => S | Promise<S>;
}
/** What a wrapped action returns: yours, your `onStop`'s, or the refusal. */
export type ActionResult<R, S> = Awaited<R> | Exclude<Awaited<S>, undefined> | ReturnType<typeof emailFailure>;
/**
 * Wraps a form action: `export const actions = { default: withEmailValidation(async (event, outcome) => { … }) }`.
 * A request with a checked method (default POST, which is what form actions get) is checked first, from a clone of
 * its body (your action still reads `request.formData()` as usual); a stopped one gets the refusal and your action
 * does not run. Every other request reaches your action unchanged, with the outcome as a second argument (`null` for
 * a method that is not checked).
 */
export declare function withEmailValidation<E extends RequestEventLike, R, S = never>(action: (event: E, outcome: EmailCheckOutcome | null) => R, options?: ActionGuardOptions<E, S>): (event: E) => Promise<ActionResult<R, S>>;
