# email-validation.org for SvelteKit

Check the email address of a sign-up, contact or newsletter form in a SvelteKit **form action**
(SvelteKit 3.4.1 or later, or 2.70.4 or a later 2.x)
with the [email-validation.org](https://email-validation.org) API before your code runs.

Install it in your SvelteKit app (it has no dependencies; `@sveltejs/kit` and `svelte` are peers your app already has):

```bash
npm install @email-validation/sveltekit
```

We ran version 1.1.3 in a new SvelteKit 3.7.1 app and a new 2.70.4 app, in development and built with `adapter-node`,
against a copy of our API. We have not yet tried it in a real production app.

**Have a version before 1.1.3? Please update.** In a built app, a refused address got SvelteKit's "Internal Error" page
(500) instead of the message in your form.

**Have a SvelteKit 3 older than 3.4.1, or a 2 older than 2.70.4? Update it: `npm install @sveltejs/kit@3` (or, to stay
on 2, `@sveltejs/kit@2`).** Older versions have [published
weaknesses](https://github.com/sveltejs/kit/security/advisories) of high severity, in SvelteKit itself and not in this
package. In SvelteKit 2 one of them stays open and is fixed only in 3: please move to SvelteKit 3 when you can.

- **Server only.** The key is read from `EV_API_KEY` on the server (or the `apiKey` option, for example from
  `$env/dynamic/private`, with `region` beside it). Import it only in `+page.server.ts` or a `$lib/server/` module: in a browser bundle the
  package throws at once.
- **Fails open.** If our API cannot answer (timeout, network, our error, no key, a 429 pause), the action runs as if
  the address were fine. `failOpen: false` refuses instead, with status 503.
- **Stops `invalid` and `disposable` by default** (`stopOn` changes it; `stopOnRemove: true` also stops
  known spam traps and complainers, which are `valid` with the action `remove`; an `unknown` caused by our
  own timeout or error never stops anyone).
- **Says when it cannot check.** With a missing or refused key, or no credits left, every address goes through and your
  server's log has one line, at most one an hour from each running instance, that starts with
  `email-validation.org: addresses are not checked`.
- **Never logs the address or the key.** The address and the key never reach a log, an error or the outcome you get (only the
  suggested correction, in `didYouMean` and in our own `message`, is an address: show it, do not log it).

## Quickstart

```ts
// src/routes/signup/+page.server.ts
import { withEmailValidation } from '@email-validation/sveltekit';
import type { Actions } from './$types';

export const actions = {
  default: withEmailValidation(async ({ request }) => {
    const data = await request.formData(); // the body is still unread: the check read a clone
    // … create the account
    return { ok: true };
  }, { stopOnRemove: true }),
} satisfies Actions;
```

```svelte
<!-- src/routes/signup/+page.svelte -->
<script lang="ts">
  import { enhance } from '$app/forms';
  let { form } = $props();
</script>

<form method="POST" use:enhance>
  <input name="email" type="email" required />
  {#if form?.emailError}<p role="alert">{form.emailError.message}</p>{/if}
  <button>Sign up</button>
</form>
```

A stopped address gets `fail(422, { emailError: { field, code, message } })` (SvelteKit's own `fail()`), so the page's
`form` prop holds the sentence to show, and your action does not run. `code` is `email_invalid`, `email_disposable`,
`email_refused` (stopped only by `stopOnRemove`), `email_catch_all`, `email_unknown` or `email_unavailable`.

Inside your own action instead (for example to send the other values back):

```ts
import { createEmailCheck, emailFailure } from '@email-validation/sveltekit';

const checkEmail = createEmailCheck({ stopOnRemove: true }); // once per module: a 429 pause is shared by its requests

export const actions = {
  default: async ({ request }) => {
    const data = await request.formData();
    const outcome = await checkEmail(data.get('email'));
    if (outcome.stop) return emailFailure(outcome, { extra: { name: data.get('name') } });
    // …
  },
} satisfies Actions;
```

## Options

`withEmailValidation(action, options)` and `createEmailCheck(options)`:

| Option | Default | What it does |
|---|---|---|
| `apiKey` | `EV_API_KEY` | your key; pass `region` beside it (keys need the "Validate addresses" permission) |
| `region` | `EV_REGION`, else `us` | `eu` sends checks to `https://api-eu.email-validation.org` (EU data residency; same key and credits); nothing is checked with any other value, a blank one too |
| `stopOn` | `['invalid', 'disposable']` | the statuses that stop: any of `invalid`, `disposable`, `catch_all`, `unknown`; `[]` stops nothing |
| `stopOnRemove` | `false` | `true`, as in the samples above, also stops every result with the action `remove`, whatever its status and whatever `stopOn` says: a known spam trap or complainer is `valid` with `remove`. An `unknown` result is never stopped by it |
| `failOpen` | `true` | `false`: a check that cannot finish refuses with 503 and `email_unavailable` |
| `timeoutMs` | `8000` | how long the request waits for our answer; nothing is retried |
| `apiTimeout` | `5` | seconds our API may spend on the check (5 to 15) |
| `messages` | the package's | your own sentences, by verdict (`invalid`, `disposable`, `catch_all`, `unknown`, `unavailable`) |
| `onResult` | none | called once with each outcome: never the checked address or the key, but the suggested correction in `didYouMean` and in our own `message` is an address too, so do not log these two; its errors are ignored |
| `fetch` | global `fetch` | for tests |

`withEmailValidation` also takes `field` (the form field or JSON key, default `email`, or a function of the parsed
body), `maxBodyBytes` (default 1 MiB; a larger body goes through unchecked), `methods` (default `['POST']`) and
`onStop(outcome, event)`: your own answer (`fail(…)`, or `redirect(…)`; returning nothing falls back to
`emailFailure`). A form action must return a plain object or `fail()`, never a `Response`.

## What it does

One `POST /v1/validate` per checked request, to `https://api.email-validation.org` (or the EU host) only, with
`Authorization: Bearer <key>`, `User-Agent: email-validation-sveltekit/<version>`, the body
`{"email": …, "timeout": 5}`, and redirects never followed. The form (URL-encoded or multipart, or a JSON body) is read
from `request.clone()`, so your action reads it as usual. JSON is read under every content type, as
`request.json()` does. Not an address (`malformed`), no field (`no_email`), a body that is neither JSON nor a form, an
encoded or oversized one: nothing is sent and the action runs. A file, or a list with an `@`
in it (two different addresses too), is refused unless `stopOn` is empty and `stopOnRemove` is off. After a 429 or 503 no check is sent
for the `Retry-After` time (30 seconds without one, at most 300). The outcome never holds the checked address or the key;
`didYouMean` and our own `message` can hold the corrected one.

## Without `process.env`: pass the key and the region together

The package reads `EV_API_KEY` and `EV_REGION` from `process.env` only. Where your settings come from the framework
(on Cloudflare, for example), pass both:

```ts
import { env } from '$env/dynamic/private';
import { createEmailCheck } from '@email-validation/sveltekit';

const checkEmail = createEmailCheck({ apiKey: env.EV_API_KEY, region: 'eu', stopOnRemove: true }); // or 'us'
```

With the key alone, the package says once in the log that no region was given, and checks in the US. With a blank region
nothing is checked.

## Licence

MIT: see [LICENSE](LICENSE) (copyright Email Validation LLC).
