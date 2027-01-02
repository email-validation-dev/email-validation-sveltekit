# Changelog

All notable changes to `@email-validation/sveltekit`. Semantic Versioning.

## [1.1.4] - 2027-01-02

- An answer counts only when it is about the address that was asked and has a status and an action of ours. Any other is
  `unexpected_response`: the address counts as not checked, and `failOpen` decides. Before, its verdict was taken for the
  address that was asked. Our API does not send such an answer. Please update to 1.1.4.

## [1.1.3] - 2027-01-01

- In a built app, a refused address got SvelteKit's "Internal Error" page (500) instead of the message in your form. Now
  the form shows the message, as it did in development. The address was refused before, too. Please update to 1.1.3.

## [1.1.2] - 2027-01-01

- The instructions in the download now install the package from npm. No change in the code. Please update to
  1.1.2.

## [1.1.1] - 2026-12-30

- Clearer documentation of `onResult`. Please do not log `didYouMean` or `message`.

## [1.1.0] - 2026-12-29

- `stopOnRemove`: also refuses every address whose result has the action `remove`, whatever its status and whatever
  `stopOn` says. A known spam trap or complainer is `valid` with the action `remove`; the person gets the code
  `email_refused` and a neutral sentence. An `unknown` result is never refused by it. It is off unless you set it, so
  an update alone refuses nobody else. To turn it on: `withEmailValidation(action, { stopOnRemove: true })`, as the
  example now does; `createEmailCheck` takes it too. An outcome now also has `action`.

## [1.0.4] - 2026-12-25

- Security fixes. Please update to 1.0.4.

## [1.0.3] - 2026-12-24

- Your server's log now says when addresses are not checked because of the API key or the credits, at most once an hour.

## [1.0.2] - 2026-12-22

- Security fixes. Please update to 1.0.2.

## [1.0.1] - 2026-12-22

### Security

- Security fixes. Please update to 1.0.1.

### Changed

- Needs SvelteKit 3.4.1 or later, or 2.70.4 or a later 2.x: the peer range is `^2.70.4 || ^3.4.1` (was `^2.0.0 ||
  ^3.0.0`). On an older one, run `npm install @sveltejs/kit@3` (or, to stay on 2, `@sveltejs/kit@2`). Please move to
  SvelteKit 3 when you can. This package's code is unchanged.

## [1.0.0] - 2026-12-15

First version.

- `withEmailValidation(action, options)`: checks the address of a form action's request (a URL-encoded or multipart
  form, or a JSON body, read from a clone) and refuses a stopped one with `fail(422, { emailError })`.
- `createEmailCheck(options)` and `emailFailure(outcome, { extra })`: the same check inside your own action.
- Stops `invalid` and `disposable` by default; fails open; never logs the address or the key.
