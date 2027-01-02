/**
 * The check itself: one `POST /v1/validate` to our API with `fetch`, and the decision whether the request stops. No
 * framework import and no Node.js API (web-standard `fetch` only), so it runs on Node.js, Deno, Bun and Cloudflare
 * Workers alike. It logs only about a refused or missing key, no credits, and a region it cannot read or was not given; what happened reaches the app through
 * `onResult` and the outcome the helpers hand to your code, and never holds the address or the key. This file is the
 * same in each of our framework packages; only `./version.ts` differs.
 */
import { PACKAGE, USER_AGENT } from './version.js';
/** Our API's two hosts: `eu` has addresses validated in the EU and their results stored there (same keys and credits). */
export const API_ORIGINS = Object.freeze({
    us: 'https://api.email-validation.org',
    eu: 'https://api-eu.email-validation.org',
});
/** The five statuses an answer can have. */
export const STATUSES = Object.freeze(['valid', 'invalid', 'catch_all', 'unknown', 'disposable']);
const ACTIONS = ['send', 'send_with_caution', 'remove', 'retry_later'];
/** The statuses `stopOn` takes. `valid` goes through, unless `stopOnRemove` stops its action. */
export const STOPPABLE = Object.freeze(['invalid', 'disposable', 'catch_all', 'unknown']);
/** Stopped unless you choose otherwise: a mailbox that cannot receive mail, and throwaway inboxes. */
export const DEFAULT_STOP_ON = Object.freeze(['invalid', 'disposable']);
/**
 * `unknown` answers that mean our side ran out of time or failed, not something about the address: they never stop a
 * request, even with `unknown` in `stopOn`.
 */
export const NEVER_STOP_REASONS = Object.freeze(['timeout', 'internal_error']);
/** Seconds our API may spend on a check (the validate `timeout` field, 5 to 15). */
export const DEFAULT_API_TIMEOUT = 5;
/** Milliseconds the request waits for our answer (body included) before it goes on unchecked. */
export const DEFAULT_TIMEOUT_MS = 8000;
/** After a 429 or 503 without Retry-After, no check is sent for this long; a longer Retry-After is cut to the max. */
export const DEFAULT_PAUSE_S = 30;
export const MAX_PAUSE_S = 300;
/** What the person sees when a request is stopped, by verdict. Replace any of them with the `messages` option. */
export const MESSAGES = Object.freeze({
    invalid: 'This address cannot receive email. Please check it for typos.',
    disposable: 'Please use a permanent email address, not a disposable one.',
    // a `valid` address stopped only for its action (`stopOnRemove`): the person is not told why
    refused: 'Please use a different email address.',
    catch_all: 'We could not confirm that this address can receive email. Please use another address.',
    unknown: 'We could not confirm that this address can receive email. Please try again or use another address.',
    unavailable: 'We could not check this address right now. Please try again in a moment.',
});
/** The reasons that mean a check could not finish: with `failOpen: false` they stop the request. */
export const UNAVAILABLE = Object.freeze([
    'no_key',
    'bad_region',
    'paused',
    'timeout',
    'network_error',
    'redirect',
    'api_error',
    'unexpected_response',
    'unexpected_error',
]);
/** Whether a value is worth a check: something@domain.tld with no spaces (anything else is never sent). */
export function looksLikeAddress(value) {
    if (typeof value !== 'string')
        return false;
    const v = value.trim();
    return v.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/.test(v);
}
/**
 * Whether there may be an address in a value: a text with an `@`, a file, or a list that holds one. An object never becomes
 * an address as text.
 */
export function holdsAddress(value) {
    // not by recursion: a visitor decides how deep it goes
    const open = [value];
    const seen = new Set();
    while (open.length > 0) {
        const one = open.pop();
        if (typeof one === 'string' && one.includes('@'))
            return true;
        if (one instanceof Blob)
            return true;
        if (!Array.isArray(one) || seen.has(one))
            continue;
        seen.add(one);
        for (const inner of one)
            open.push(inner);
    }
    return false;
}
/** Retry-After in seconds: delay-seconds, or an HTTP date; anything else is null. */
export function retryAfterSeconds(value, nowMs) {
    if (typeof value !== 'string')
        return null;
    const text = value.trim();
    if (/^\d+$/.test(text))
        return Number(text);
    if (!/^[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(text))
        return null;
    const at = Date.parse(text);
    return Number.isNaN(at) ? null : Math.max(0, Math.ceil((at - nowMs) / 1000));
}
function asRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {};
}
function inBrowser() {
    const g = globalThis;
    return typeof g.window !== 'undefined' && typeof g.document !== 'undefined';
}
/** Our key in the environment, on the server only (the browser bundle has no `process.env` for it). */
function envKey() {
    if (typeof process === 'undefined' || !process.env)
        return '';
    // spelled out, not process.env[name], so a bundler that replaces known variables sees exactly these two
    const value = process.env.EV_API_KEY;
    return typeof value === 'string' ? value.trim() : '';
}
/** The region a setting names. Not set is `us`; `us` and `eu` count in any case, with spaces around. Null for any other
 * value, a blank one too: then nothing is checked. */
function evRegion(value) {
    if (value === undefined)
        return 'us';
    const named = typeof value === 'string' ? value.trim().toLowerCase() : '';
    return named === 'us' || named === 'eu' ? named : null;
}
/** The region of the environment: that of `EV_REGION`, `us` where it is not set or there is no `process.env`. */
function envRegion() {
    return typeof process === 'undefined' || !process.env ? 'us' : evRegion(process.env.EV_REGION);
}
/** Whether `EV_REGION` is there at all, a blank one too. */
function envHasRegion() {
    return typeof process !== 'undefined' && !!process.env && 'EV_REGION' in process.env;
}
function fail(message) {
    throw new TypeError(`${PACKAGE}: ${message}`);
}
/** Checks the options once, at construction: a mistake there is a programming error and throws. */
function settings(options) {
    if (options === null || typeof options !== 'object')
        fail('options must be an object.');
    if (inBrowser()) {
        fail('this package runs on the server only (an action, a server route, middleware), never in the browser.');
    }
    const { apiKey, region, stopOn, stopOnRemove, failOpen, timeoutMs, apiTimeout, messages, onResult } = options;
    if (apiKey !== undefined && (typeof apiKey !== 'string' || !/^\S+$/.test(apiKey))) {
        fail('apiKey must be a non-empty string without spaces (or leave it out to use EV_API_KEY).');
    }
    if (region !== undefined && typeof region !== 'string')
        fail("region must be 'us' or 'eu'.");
    if (stopOn !== undefined) {
        if (!Array.isArray(stopOn))
            fail('stopOn must be an array of statuses.');
        for (const status of stopOn) {
            if (status === 'valid')
                fail('stopOn cannot hold valid: a valid address always goes through.');
            if (!STOPPABLE.includes(status)) {
                fail(`stopOn holds ${JSON.stringify(status)}, which is not one of ${STOPPABLE.join(', ')}.`);
            }
        }
    }
    if (stopOnRemove !== undefined && typeof stopOnRemove !== 'boolean')
        fail('stopOnRemove must be true or false.');
    if (failOpen !== undefined && typeof failOpen !== 'boolean')
        fail('failOpen must be true or false.');
    // a timer longer than 2^31 - 1 ms fires at once in Node.js and browsers
    if (timeoutMs !== undefined && !(typeof timeoutMs === 'number' && timeoutMs > 0 && timeoutMs <= 2_147_483_647)) {
        fail('timeoutMs must be a number of milliseconds above 0 (at most 2147483647).');
    }
    if (apiTimeout !== undefined && !(Number.isInteger(apiTimeout) && apiTimeout >= 5 && apiTimeout <= 15)) {
        fail('apiTimeout must be a whole number of seconds from 5 to 15.');
    }
    const merged = { ...MESSAGES };
    if (messages !== undefined) {
        if (messages === null || typeof messages !== 'object')
            fail('messages must be an object.');
        for (const [key, text] of Object.entries(messages)) {
            if (!(key in MESSAGES))
                fail(`messages has ${JSON.stringify(key)}, not one of ${Object.keys(MESSAGES).join(', ')}.`);
            if (text === undefined)
                continue;
            if (typeof text !== 'string' || text.trim() === '')
                fail(`messages.${key} must be a non-empty string.`);
            merged[key] = text;
        }
    }
    if (onResult !== undefined && typeof onResult !== 'function')
        fail('onResult must be a function.');
    if (options.fetch !== undefined && typeof options.fetch !== 'function')
        fail('fetch must be a function.');
    const fetchFn = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
    return {
        apiKey,
        region: region === undefined ? undefined : evRegion(region),
        stopOn: Object.freeze([...new Set(stopOn ?? DEFAULT_STOP_ON)]),
        stopOnRemove: stopOnRemove ?? false,
        failOpen: failOpen ?? true,
        timeoutMs: timeoutMs ?? DEFAULT_TIMEOUT_MS,
        apiTimeout: apiTimeout ?? DEFAULT_API_TIMEOUT,
        messages: Object.freeze(merged),
        onResult,
        fetch: fetchFn,
    };
}
function blank() {
    return {
        stop: false,
        checked: false,
        status: null,
        reason: null,
        action: null,
        disposable: false,
        didYouMean: null,
        requestId: null,
        unchecked: null,
        error: null,
        verdict: null,
        code: null,
        message: null,
    };
}
/** Frees a response's connection when its body is not read. */
async function discard(response) {
    try {
        await response.body?.cancel();
    }
    catch {
        // already closed
    }
}
/** True when `text` holds 12 or more characters of the key in a row: such a value is never kept. */
function sharesKey(text, key) {
    const run = 12;
    if (key.length < run)
        return key !== '' && text.includes(key);
    for (let i = 0; i + run <= key.length; i++)
        if (text.includes(key.slice(i, i + run)))
            return true;
    return false;
}
/** Our error code as sent (lowercase, digits, `_`), never cleaned into shape: anything else is no code. */
function codeOf(value, key) {
    return typeof value === 'string' && /^[a-z][a-z0-9_]{0,63}$/.test(value) && !sharesKey(value, key) ? value : '';
}
/** A request id of our shape (`req_` and letters or digits), else null. */
function requestIdOf(value, key) {
    return typeof value === 'string' && /^req_[A-Za-z0-9]{1,60}$/.test(value) && !sharesKey(value, key) ? value : null;
}
/** One of our reasons (lowercase and `_`), else null. */
function reasonOf(value, key) {
    return typeof value === 'string' && /^[a-z_]{1,64}$/.test(value) && !sharesKey(value, key) ? value : null;
}
/** The form under which two texts are the same address: the one rule of all our packages. */
function addressKey(text) {
    const at = text.lastIndexOf('@') + 1;
    const name = text.slice(0, at).replace(/[A-Z]/g, (c) => c.toLowerCase());
    const domain = text.slice(at).replace(/[^\u0530-\u1dff\u1f00-\uffff]+/g, (typed) => typed.toLowerCase());
    const own = domain.includes('\u03c2') || domain !== domain.normalize('NFC');
    return name + (own ? `${text.slice(at)} ` : domain);
}
/**
 * Whether an answer is about the address we sent: a verdict on another one, or on none, is no result. An international
 * domain may come back in its ASCII form. With the reason `normalized` our API took the dots at the ends of the name
 * away, so the address we sent may lose them; the one in the answer never does.
 */
function isAbout(answer, sent) {
    if (typeof answer.email !== 'string')
        return false;
    const got = addressKey(answer.email.trim());
    const at = sent.lastIndexOf('@');
    const domain = sent.slice(at + 1);
    const names = [sent.slice(0, at)];
    const domains = [domain];
    const bare = sent.slice(0, at).replace(/^\.+|\.{1,254}$/g, '');
    if (answer.reason === 'normalized' && bare !== '')
        names.push(bare);
    // only letters outside ASCII have another form; a sign that a URL reads otherwise is in no domain
    if (/[^ -~]/.test(domain) && !/[/?#:\\%]/.test(domain)) {
        try {
            domains.push(new URL(`http://${domain}`).hostname.replace(/\.$/, ''));
        }
        catch {
            // no domain: then only the text we sent counts
        }
    }
    return names.some((name) => domains.some((one) => addressKey(`${name}@${one}`) === got));
}
const said = new Set();
/** One line in the log, once per server process or isolate: never a value, the address or the key. */
function sayOnce(line) {
    if (said.has(line))
        return;
    said.add(line);
    try {
        console.error(`${PACKAGE}: ${line}`);
    }
    catch {
        // a log that fails never changes what happens to the request
    }
}
/** What a refused key means, by our API's error code, and what to do. */
const KEY_LINES = Object.freeze({
    missing_key: 'no usable API key is set. Give this server its API key',
    unauthorized: 'our API does not know this API key. Copy it again from your dashboard, or make a new one',
    forbidden: 'our API refuses this API key or its account. The key needs the permission "Validate addresses", and an account with EU-only processing needs the region eu. See your dashboard',
    forbidden_origin: 'this API key is for web pages. Make one for a server in your dashboard',
    insufficient_credits: 'no credits are left. Buy credits in your dashboard',
    key_daily_cap: 'this API key has used its credits for today. Raise its daily limit in your dashboard',
    http_401: 'our API refused this API key (401). Copy it again from your dashboard',
    http_402: 'our API says that no credits are left (402). Buy credits in your dashboard',
    http_403: 'our API refused this server (403). Check its API key in your dashboard',
});
const KEY_LINE_EVERY_MS = 3_600_000;
let keyLineAt = null;
/** One line in the server's log at the first refused key, then at most one an hour: never the key, never an address. */
function sayKeyRefused(code) {
    const line = Object.hasOwn(KEY_LINES, code) ? KEY_LINES[code] : undefined;
    const now = Date.now();
    if (line === undefined || (keyLineAt !== null && Math.abs(now - keyLineAt) < KEY_LINE_EVERY_MS))
        return;
    keyLineAt = now;
    try {
        console.error(`email-validation.org: addresses are not checked: ${line}.`);
    }
    catch {
        // a log that fails never changes what happens to the visitor
    }
}
export function createChecker(options = {}) {
    const s = settings(options);
    if (s.region === null)
        sayOnce('not checked: region is neither us nor eu.');
    // The key was handed over, so the settings may be where this package cannot see them: EV_REGION too.
    if (s.apiKey !== undefined && s.region === undefined && !envKey() && !envHasRegion()) {
        sayOnce("no region is set beside apiKey: addresses are checked in the US. Pass region, 'eu' or 'us', beside apiKey.");
    }
    // Until when no check is sent, after our API asked to wait. Lives as long as this helper (the server process or
    // the edge isolate).
    let pausedUntil = 0;
    /** Applies `failOpen` to a request that was not checked. */
    function skipped(why, error = null) {
        if (why === 'no_key')
            sayKeyRefused('missing_key');
        else if (error)
            sayKeyRefused(Object.hasOwn(KEY_LINES, error.code) ? error.code : `http_${error.httpStatus}`);
        const outcome = { ...blank(), unchecked: why, error };
        if (!s.failOpen && UNAVAILABLE.includes(why))
            return stopped(outcome, 'unavailable');
        return outcome;
    }
    function stopped(outcome, verdict) {
        let message = s.messages[verdict];
        // only our own sentence gets the suggestion; yours is shown as you wrote it
        if (verdict === 'invalid' && outcome.didYouMean && message === MESSAGES.invalid) {
            message = `${message} Did you mean ${outcome.didYouMean}?`;
        }
        return { ...outcome, stop: true, verdict, code: `email_${verdict}`, message };
    }
    async function call(email, apiKey, region) {
        const origin = API_ORIGINS[region];
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), s.timeoutMs);
        let response;
        let text;
        try {
            // One signal bounds the answer and its body. Never retried: the check may have run and been charged, and the
            // person is waiting.
            response = await s.fetch(`${origin}/v1/validate`, {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${apiKey}`,
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                    'User-Agent': USER_AGENT,
                },
                body: JSON.stringify({ email, timeout: s.apiTimeout }),
                redirect: 'manual',
                signal: controller.signal,
            });
            if ((response.status >= 300 && response.status < 400) || response.type === 'opaqueredirect') {
                await discard(response);
                return skipped('redirect');
            }
            text = await response.text();
        }
        catch {
            return skipped(controller.signal.aborted ? 'timeout' : 'network_error');
        }
        finally {
            clearTimeout(timer);
        }
        let body = null;
        try {
            body = JSON.parse(text);
        }
        catch {
            // not JSON: handled below
        }
        const record = asRecord(body);
        const headerId = requestIdOf(response.headers.get('x-request-id'), apiKey);
        if (response.status === 200) {
            const status = STATUSES.find((one) => one === record.status);
            const action = ACTIONS.find((one) => one === record.action);
            // only a complete answer about this address decides; anything else counts as not checked
            if (!status || !action || !isAbout(record, email))
                return skipped('unexpected_response');
            const outcome = {
                ...blank(),
                checked: true,
                status,
                reason: reasonOf(record.reason, apiKey),
                action,
                disposable: record.disposable === true,
                didYouMean: looksLikeAddress(record.did_you_mean) && !sharesKey(record.did_you_mean, apiKey)
                    ? record.did_you_mean.trim()
                    : null,
                requestId: requestIdOf(record.request_id, apiKey) ?? headerId,
            };
            return decide(outcome);
        }
        const error = asRecord(record.error);
        const code = codeOf(error.code, apiKey) || 'unexpected_response';
        const detail = { code, httpStatus: response.status };
        const requestId = requestIdOf(error.request_id, apiKey) ?? headerId;
        if ((response.status === 429 || response.status === 503) && code !== 'key_daily_cap') {
            const after = retryAfterSeconds(response.headers.get('retry-after'), Date.now());
            pausedUntil = Date.now() + Math.min(after === null ? DEFAULT_PAUSE_S : after, MAX_PAUSE_S) * 1000;
        }
        return { ...skipped('api_error', detail), requestId };
    }
    function decide(outcome) {
        const status = outcome.status;
        if (status === 'unknown' && NEVER_STOP_REASONS.includes(outcome.reason)) {
            return outcome;
        }
        if (status !== 'valid' && s.stopOn.includes(status)) {
            return stopped(outcome, status);
        }
        // a `valid` (or other) answer flagged disposable stops too while `disposable` is stopped
        if (outcome.disposable && s.stopOn.includes('disposable'))
            return stopped(outcome, 'disposable');
        // an unknown result is never stopped for its action
        if (s.stopOnRemove && outcome.action === 'remove' && status !== 'unknown') {
            return stopped(outcome, status === 'valid' ? 'refused' : status);
        }
        return outcome;
    }
    async function check(email) {
        try {
            if (email === undefined || email === null || (typeof email === 'string' && email.trim() === '')) {
                return skipped('no_email');
            }
            if (typeof email !== 'string') {
                // code that turns it back into one text would keep an address nobody checked
                const outcome = skipped('malformed');
                return (s.stopOn.length > 0 || s.stopOnRemove) && holdsAddress(email) ? stopped(outcome, 'invalid') : outcome;
            }
            if (!looksLikeAddress(email))
                return skipped('malformed');
            const apiKey = s.apiKey ?? envKey();
            if (!apiKey || /\s/.test(apiKey))
                return skipped('no_key');
            const region = s.region === undefined ? envRegion() : s.region;
            if (region === null) {
                sayOnce(`not checked: ${s.region === null ? 'region' : 'EV_REGION'} is neither us nor eu.`);
                return skipped('bad_region');
            }
            if (Date.now() < pausedUntil)
                return skipped('paused');
            return await call(email.trim(), apiKey, region);
        }
        catch {
            return skipped('unexpected_error');
        }
    }
    function report(outcome) {
        if (!s.onResult)
            return;
        try {
            const returned = s.onResult(outcome);
            if (returned && typeof returned.catch === 'function') {
                returned.catch(() => { });
            }
        }
        catch {
            // the callback never changes what happens to the request
        }
    }
    return { check, skipped: (why) => skipped(why), report };
}
/**
 * A check for one address, for an action or any server code: `await checkEmail(formData.get('email'))`. It
 * never throws for a check that fails (see {@link EmailCheckOutcome}); it throws at construction for a wrong option.
 */
export function createEmailCheck(options = {}) {
    const checker = createChecker(options);
    return async (email) => {
        const outcome = await checker.check(email);
        checker.report(outcome);
        return outcome;
    };
}
/**
 * The outcome as one header-safe line (no address, no suggestion): `checked; status=valid; reason=accepted`, or
 * `unchecked; reason=timeout` (with `; code=…; http=…` for our API's errors).
 */
export function describeOutcome(outcome) {
    const clean = (value) => value.replace(/[^A-Za-z0-9_.-]/g, '');
    if (outcome.checked && outcome.status) {
        const parts = [`checked; status=${clean(outcome.status)}`];
        if (outcome.reason)
            parts.push(`reason=${clean(outcome.reason)}`);
        if (outcome.stop)
            parts.push('stopped');
        return parts.join('; ');
    }
    const parts = [`unchecked; reason=${clean(outcome.unchecked ?? 'unexpected_error')}`];
    if (outcome.error)
        parts.push(`code=${clean(outcome.error.code)}`, `http=${outcome.error.httpStatus}`);
    if (outcome.stop)
        parts.push('stopped');
    return parts.join('; ');
}
