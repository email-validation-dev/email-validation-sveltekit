/** The package's version (package.json `version`; a test keeps them equal). */
export const VERSION = '1.1.1';
/** The package's name, in the errors its options throw. */
export const PACKAGE = '@email-validation/sveltekit';
/** Sent with every check, so our API can tell which integration sent it. */
export const USER_AGENT = `email-validation-sveltekit/${VERSION}`;
