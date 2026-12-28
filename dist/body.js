/**
 * Finding the address in a request: the body is read from `request.clone()` (the request itself stays unread for your
 * handler), up to `maxBodyBytes`, as JSON or as a form (urlencoded or multipart). Web-standard `Request` only, so it
 * runs on every server runtime. This file is the same in each of our framework packages.
 */
import { holdsAddress } from './check.js';
import { PACKAGE } from './version.js';
/** The largest body read, in bytes (1 MiB). A larger one is not checked and goes through. */
export const DEFAULT_MAX_BODY_BYTES = 1024 * 1024;
export function bodySettings(options) {
    const { field, maxBodyBytes } = options;
    if (field !== undefined && typeof field !== 'function' && (typeof field !== 'string' || field === '')) {
        throw new TypeError(`${PACKAGE}: field must be a field name or a function.`);
    }
    if (maxBodyBytes !== undefined && !(Number.isInteger(maxBodyBytes) && maxBodyBytes > 0)) {
        throw new TypeError(`${PACKAGE}: maxBodyBytes must be a whole number of bytes above 0.`);
    }
    return { field: field ?? 'email', maxBodyBytes: maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES };
}
/** The body's bytes, read up to `max` (a chunked body too); null when it is longer. */
async function readBounded(body, max) {
    const reader = body.getReader();
    const chunks = [];
    let size = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done)
            break;
        size += value.byteLength;
        if (size > max) {
            // not awaited: cancelling one branch of a cloned (teed) body settles only once the other branch is done too,
            // and that branch is your handler's
            reader.cancel().catch(() => { });
            return null;
        }
        chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let at = 0;
    for (const chunk of chunks) {
        bytes.set(chunk, at);
        at += chunk.byteLength;
    }
    return bytes;
}
/** The media type alone, lower case (`multipart/form-data`), or '' when there is none. */
export function mediaType(contentType) {
    return ((contentType ?? '').split(';')[0] ?? '').trim().toLowerCase();
}
const JSON_TYPE = /^application\/([a-z0-9.+-]+\+)?json$/;
const FORM_TYPES = ['application/x-www-form-urlencoded', 'multipart/form-data'];
/** What `request.json()` gives for these bytes, whatever their content type; null when it would throw. */
function readJson(bytes) {
    try {
        return { kind: 'json', value: JSON.parse(new TextDecoder().decode(bytes)) };
    }
    catch {
        return null;
    }
}
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
/** The values of the field in one reading of the body (a form can hold several). */
function valuesIn(parsed, field) {
    if (typeof field === 'function')
        return [field(parsed)];
    if (parsed.kind === 'form')
        return parsed.value.getAll(field);
    return isObject(parsed.value) && Object.hasOwn(parsed.value, field) ? [parsed.value[field]] : [];
}
/** Nothing in it: not there, blank, or a file field nobody used. */
const isBlank = (value) => value === undefined ||
    value === null ||
    (typeof value === 'string' ? value.trim() === '' : value instanceof Blob && value.size === 0);
/** The one value among those the handler may take: a list of them when they hold different addresses. */
function oneOf(values) {
    const given = values.filter((value) => !isBlank(value));
    const addresses = given.filter(holdsAddress);
    const different = new Set(addresses.map((value) => (typeof value === 'string' ? value.trim() : value)));
    return different.size > 1 ? addresses : (addresses[0] ?? given[0]);
}
/**
 * The value at the address field, or why there is none. Reads a clone; the request's own body is left for your code. A
 * handler's `request.json()` does not look at the content type, so JSON is read under every type; a value that is not one
 * text comes back as it is, and different addresses (a field sent twice, a form that is JSON too) as a list.
 * Throws only for an error inside a `field` function you passed.
 */
export async function emailFromRequest(request, settings) {
    const contentType = request.headers.get('content-type') ?? '';
    const type = mediaType(contentType);
    const encoding = (request.headers.get('content-encoding') ?? '').trim().toLowerCase();
    const encoded = encoding !== '' && encoding !== 'identity';
    const lengthHeader = request.headers.get('content-length');
    const declared = lengthHeader !== null && /^\d+$/.test(lengthHeader.trim()) ? Number(lengthHeader) : null;
    if (declared !== null && declared > settings.maxBodyBytes)
        return { skip: 'body_too_large' };
    let bytes;
    try {
        if (request.bodyUsed)
            return { skip: 'unreadable_body' };
        const copy = request.clone();
        bytes = copy.body ? await readBounded(copy.body, settings.maxBodyBytes) : new Uint8Array(0);
    }
    catch {
        return { skip: 'unreadable_body' };
    }
    if (bytes === null)
        return { skip: 'body_too_large' };
    // a body shorter than its Content-Length was cut on the way (a proxy's or the server's limit): a cut address is
    // never checked
    if (declared !== null && bytes.byteLength !== declared)
        return { skip: 'body_incomplete' };
    const json = readJson(bytes);
    let form = null;
    try {
        // packed bytes are no form, even where the parser finds a field in them
        if (encoded)
            new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        // the parser the handler's request.formData() uses decides by itself whether the type is a form's
        const value = await new Response(bytes, { headers: { 'content-type': contentType } }).formData();
        form = { kind: 'form', value };
    }
    catch {
        // no form: the JSON decides
    }
    const readable = json !== null && (form === null || isObject(json.value)) ? json : null;
    if (form === null && readable === null) {
        const known = JSON_TYPE.test(type) || FORM_TYPES.includes(type);
        return { skip: known && !encoded ? 'unreadable_body' : 'unsupported_body' };
    }
    if (form === null || readable === null) {
        const email = oneOf(valuesIn((form ?? readable), settings.field));
        return encoded && email === undefined ? { skip: 'unsupported_body' } : { email };
    }
    // one body, two readings, and the handler may take either
    const inForm = attempt(() => valuesIn(form, settings.field));
    const inJson = attempt(() => valuesIn(readable, settings.field));
    if (inForm === null && inJson === null)
        return { email: valuesIn(form, settings.field) };
    // a `field` function that reads the form only: what the JSON holds is not known, so the form's address alone is none
    if (inJson === null)
        return { email: inForm };
    return { email: oneOf([...(inForm ?? []), ...inJson]) };
}
/** What `read` gives, or null when your `field` function cannot read this kind of body. */
function attempt(read) {
    try {
        return read();
    }
    catch {
        return null;
    }
}
