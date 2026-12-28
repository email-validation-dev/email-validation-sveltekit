/**
 * Finding the address in a request: the body is read from `request.clone()` (the request itself stays unread for your
 * handler), up to `maxBodyBytes`, as JSON or as a form (urlencoded or multipart). Web-standard `Request` only, so it
 * runs on every server runtime. This file is the same in each of our framework packages.
 */
import { type Unchecked } from './check.ts';
/** The largest body read, in bytes (1 MiB). A larger one is not checked and goes through. */
export declare const DEFAULT_MAX_BODY_BYTES: number;
/** What a `field` function gets: the parsed JSON value, or the form's fields. */
export type ParsedBody = {
    kind: 'json';
    value: unknown;
} | {
    kind: 'form';
    value: FormData;
};
export interface BodyOptions {
    /**
     * Where the address is: a top-level JSON key or form field name (default `email`), or a function that picks it from
     * the parsed body (for a nested JSON key, say).
     */
    field?: string | ((body: ParsedBody) => unknown);
    /** The largest body read, in bytes. Default 1 MiB. A larger body is not checked and goes through. */
    maxBodyBytes?: number;
}
export interface BodySettings {
    field: string | ((body: ParsedBody) => unknown);
    maxBodyBytes: number;
}
export declare function bodySettings(options: BodyOptions): BodySettings;
/** The media type alone, lower case (`multipart/form-data`), or '' when there is none. */
export declare function mediaType(contentType: string | null): string;
/**
 * The value at the address field, or why there is none. Reads a clone; the request's own body is left for your code. A
 * handler's `request.json()` does not look at the content type, so JSON is read under every type; a value that is not one
 * text comes back as it is, and different addresses (a field sent twice, a form that is JSON too) as a list.
 * Throws only for an error inside a `field` function you passed.
 */
export declare function emailFromRequest(request: Request, settings: BodySettings): Promise<{
    email: unknown;
} | {
    skip: Unchecked;
}>;
