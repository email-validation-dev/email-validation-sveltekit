/**
 * The request-level helper on web-standard `Request` and `Response` only: it reads the address from a clone of the
 * body, checks it, and says whether the request stops (the framework file turns that into its own answer). The same in
 * each of our framework packages that gets a web `Request`.
 */
import { type BodyOptions } from './body.ts';
import { type EmailCheckOptions, type EmailCheckOutcome } from './check.ts';
/** Your own refusal. Default: {@link stopResponse}, also when your function returns nothing. */
export type OnStop = (outcome: EmailCheckOutcome, request: Request) => Response | Promise<Response>;
export interface GuardOptions extends EmailCheckOptions, BodyOptions {
    /** The HTTP methods that are checked (upper case). Default `['POST']`; every other method goes through unchecked. */
    methods?: readonly string[];
    /** Your own refusal response. */
    onStop?: OnStop;
}
/**
 * The default refusal: HTTP 422 (503 for `unavailable`, with `failOpen: false`), `Cache-Control: no-store`, as JSON
 * `{"error":{"code","message","status"}}` when the request sent or accepts JSON, else the message as plain text.
 * For the code `email_refused` that `status` is null.
 */
export declare function stopResponse(outcome: EmailCheckOutcome, request: Request): Response;
export interface Guard {
    /** Whether a request's method is one that is checked. */
    covers(request: Request): boolean;
    /** Reads and checks one request, reports the outcome (`onResult`) and returns it. Never throws. */
    inspect(request: Request): Promise<EmailCheckOutcome>;
    /** The refusal for a stopped outcome (`onStop`, else, or when it returns nothing, {@link stopResponse}). */
    refuse(outcome: EmailCheckOutcome, request: Request): Promise<Response>;
}
export declare function createGuard(options?: GuardOptions): Guard;
