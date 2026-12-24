# Text entered before hydration

The server sends every page with its form already visible. On a slow connection
the scripts arrive later, and a person, the browser or a password manager can
fill a field before Vue takes the page over. BES-688: that text disappeared.

## Why Vue drops it

On hydration Vue writes the model over the field, and the model is still empty.
`v-model` keeps early text only on `type="text"` and `<textarea>`. It does not
on `type="email"` or `type="password"`, or on a checkbox, and a plain `:value`
binding never does.

## What we do

`vEarlyInput` (`app/utils/early-input-directive.ts`) remembers the state of a
server-rendered field until Vue has mounted it, puts it back one tick later and
calls the bound function, which copies the field into the model:

```vue
<input
  v-model="value"
  v-early-input="dispatchInput"
  type="email"
>
```

- `UiFormInput`, `UiFormCheckbox` and `UiFormOtp` have it, so every form built
  from them is covered. Import it in a component that has its own `<input>` on
  a server-rendered page.
- It does nothing for an untouched field or a field created in the browser.
- The bound function runs only when there is something to keep. In
  `UiFormInput` it sends an `input` event, not `change`, so a half-typed
  address does not show an error.
- A two-factor code entered early stays in the field but is not sent by
  itself. A browser can restore an old code on reload, and each wrong code
  counts toward the account lock. The person presses "Verify".

## Limits

- Chrome hides a password it filled by itself from scripts until the first
  click or key press. The directive cannot see such a value.
- A press on the submit button before hydration still makes the browser submit
  the form by itself, which reloads the page.

## Tests

- `tests/unit/utils/early-input-directive.spec.ts` hydrates single fields.
- `tests/e2e/auth/early-input.spec.ts` holds back the scripts, fills the
  sign-in, sign-up, forgot password, new password and two-factor pages, and
  checks the request that each form sends.
