/** Our API's two hosts: `eu` has addresses validated in the EU and their results stored there (same keys and credits). */
export declare const API_ORIGINS: Readonly<{
    us: "https://api.email-validation.org";
    eu: "https://api-eu.email-validation.org";
}>;
export type Region = keyof typeof API_ORIGINS;
/** The five statuses an answer can have. */
export declare const STATUSES: readonly ["valid", "invalid", "catch_all", "unknown", "disposable"];
export type Status = (typeof STATUSES)[number];
declare const ACTIONS: readonly ['send', 'send_with_caution', 'remove', 'retry_later'];
/** What our API says to do with an address. */
export type Action = (typeof ACTIONS)[number];
/** The statuses `stopOn` takes. `valid` goes through, unless `stopOnRemove` stops its action. */
export declare const STOPPABLE: readonly ["invalid", "disposable", "catch_all", "unknown"];
export type StoppableStatus = (typeof STOPPABLE)[number];
/** Stopped unless you choose otherwise: a mailbox that cannot receive mail, and throwaway inboxes. */
export declare const DEFAULT_STOP_ON: readonly StoppableStatus[];
/**
 * `unknown` answers that mean our side ran out of time or failed, not something about the address: they never stop a
 * request, even with `unknown` in `stopOn`.
 */
export declare const NEVER_STOP_REASONS: readonly ["timeout", "internal_error"];
/** Seconds our API may spend on a check (the validate `timeout` field, 5 to 15). */
export declare const DEFAULT_API_TIMEOUT = 5;
/** Milliseconds the request waits for our answer (body included) before it goes on unchecked. */
export declare const DEFAULT_TIMEOUT_MS = 8000;
/** After a 429 or 503 without Retry-After, no check is sent for this long; a longer Retry-After is cut to the max. */
export declare const DEFAULT_PAUSE_S = 30;
export declare const MAX_PAUSE_S = 300;
/** What the person sees when a request is stopped, by verdict. Replace any of them with the `messages` option. */
export declare const MESSAGES: Readonly<{
    invalid: "This address cannot receive email. Please check it for typos.";
    disposable: "Please use a permanent email address, not a disposable one.";
    refused: "Please use a different email address.";
    catch_all: "We could not confirm that this address can receive email. Please use another address.";
    unknown: "We could not confirm that this address can receive email. Please try again or use another address.";
    unavailable: "We could not check this address right now. Please try again in a moment.";
}>;
export type Verdict = keyof typeof MESSAGES;
/**
 * Why a request was not checked. The request goes through for every one of them, except that with `failOpen: false`
 * the ones in {@link UNAVAILABLE} stop it with the `unavailable` message.
 * - `no_email`: the field is missing or empty; `malformed`: not an address (never sent). Your own validation answers a
 *   text that is none, a number or a tick box; a file, or a list with an `@` in it (two different addresses
 *   too), is refused with the `invalid` message unless `stopOn` is empty and `stopOnRemove` is off;
 * - `unsupported_body`, `unreadable_body`, `body_too_large`, `body_incomplete`: the request body is not JSON or a form,
 *   does not parse, is over `maxBodyBytes`, or holds fewer bytes than its Content-Length says;
 * - `no_key`: no API key; `bad_region`: the region is neither `us` nor `eu`;
 * - `paused`: our API asked to wait (429 or 503) and that time has not passed;
 * - `timeout`, `network_error`, `redirect`, `api_error` (our error `code` and HTTP status in `error`),
 *   `unexpected_response` (no complete answer about this address), `unexpected_error`: the check could not finish.
 */
export type Unchecked = 'no_email' | 'malformed' | 'unsupported_body' | 'unreadable_body' | 'body_too_large' | 'body_incomplete' | 'no_key' | 'bad_region' | 'paused' | 'timeout' | 'network_error' | 'redirect' | 'api_error' | 'unexpected_response' | 'unexpected_error';
/** The reasons that mean a check could not finish: with `failOpen: false` they stop the request. */
export declare const UNAVAILABLE: readonly Unchecked[];
/** What one check found and decided. It never holds the address or the key. */
export interface EmailCheckOutcome {
    /** Whether the request is stopped. */
    stop: boolean;
    /** Whether our API answered with a result (`status` is then set). */
    checked: boolean;
    status: Status | null;
    reason: string | null;
    /** What our API says to do: `send`, `send_with_caution`, `remove` or `retry_later`. For your code, not for the person. */
    action: Action | null;
    /** The answer's `disposable` flag. */
    disposable: boolean;
    /** A suggested correction for a typo, when the API has one (it is an address: show it, do not log it). */
    didYouMean: string | null;
    /** Our API's request id (for support), when there was an answer. */
    requestId: string | null;
    /** Why no result decided the request; null when one did. */
    unchecked: Unchecked | null;
    /** Our API's error code and HTTP status, for `unchecked: 'api_error'`. */
    error: {
        code: string;
        httpStatus: number;
    } | null;
    /** When stopped: which message (`invalid`, `disposable`, `refused`, `catch_all`, `unknown` or `unavailable`). */
    verdict: Verdict | null;
    /** When stopped: `email_<verdict>`, a stable code for your form or API client. */
    code: string | null;
    /** When stopped: the message for the person (yours from `messages`, else {@link MESSAGES}). */
    message: string | null;
}
export type FetchFn = (input: string, init: RequestInit) => Promise<Response>;
export interface EmailCheckOptions {
    /** Your API key. Default: the `EV_API_KEY` environment variable, read on the server at each check. */
    apiKey?: string;
    /**
     * `eu` sends checks to our EU host (EU data residency; the same key works), `us` to our US host, in any case;
     * nothing is checked with any other value, a blank one too. Not set: `EV_REGION`, else `us`. Pass it beside `apiKey`
     * where the server has no environment variables.
     */
    region?: string;
    /** The statuses that stop a request. Default `['invalid', 'disposable']`; `[]` stops nothing. `valid` is not one of them. */
    stopOn?: readonly StoppableStatus[];
    /**
     * Also stops every result whose action is `remove`, whatever its status and whatever `stopOn` says: a known spam trap
     * or complainer is `valid` with the action `remove`. An `unknown` result is never stopped by it. Default `false`: only
     * `stopOn` decides.
     */
    stopOnRemove?: boolean;
    /** `false`: a check that cannot finish (see {@link UNAVAILABLE}) stops the request. Default `true`. */
    failOpen?: boolean;
    /** How long a request waits for our answer, in milliseconds. Default 8000. Nothing is retried. */
    timeoutMs?: number;
    /** Seconds our API may spend on the check (5 to 15). Default 5. */
    apiTimeout?: number;
    /** Your own words for the person, by verdict. */
    messages?: Partial<Record<Verdict, string>>;
    /**
     * Called once with each outcome (checked, stopped or not checked). Opt-in; without it only a refused key is logged. An error it
     * throws (or a promise it rejects) is ignored, and a promise it returns is not awaited.
     */
    onResult?: (outcome: EmailCheckOutcome) => unknown;
    /** For tests and proxies: the `fetch` to use. Default: the global `fetch`. */
    fetch?: FetchFn;
}
/** Whether a value is worth a check: something@domain.tld with no spaces (anything else is never sent). */
export declare function looksLikeAddress(value: unknown): value is string;
/**
 * Whether there may be an address in a value: a text with an `@`, a file, or a list that holds one. An object never becomes
 * an address as text.
 */
export declare function holdsAddress(value: unknown): boolean;
/** Retry-After in seconds: delay-seconds, or an HTTP date; anything else is null. */
export declare function retryAfterSeconds(value: string | null, nowMs: number): number | null;
/** The machinery behind the public helpers: one per helper, so a pause after a 429 is shared by its requests. */
export interface Checker {
    /** Checks one value (any type: anything but an address is not sent) and decides. Never throws. */
    check(email: unknown): Promise<EmailCheckOutcome>;
    /** The outcome for a request that had nothing to check (see {@link Unchecked}). */
    skipped(why: Unchecked): EmailCheckOutcome;
    /** Hands the outcome to `onResult`, if there is one, ignoring its errors. */
    report(outcome: EmailCheckOutcome): void;
}
export declare function createChecker(options?: EmailCheckOptions): Checker;
/**
 * A check for one address, for an action or any server code: `await checkEmail(formData.get('email'))`. It
 * never throws for a check that fails (see {@link EmailCheckOutcome}); it throws at construction for a wrong option.
 */
export declare function createEmailCheck(options?: EmailCheckOptions): (email: unknown) => Promise<EmailCheckOutcome>;
/**
 * The outcome as one header-safe line (no address, no suggestion): `checked; status=valid; reason=accepted`, or
 * `unchecked; reason=timeout` (with `; code=…; http=…` for our API's errors).
 */
export declare function describeOutcome(outcome: EmailCheckOutcome): string;
export {};
