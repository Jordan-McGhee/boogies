# Analytics

Two vendor scripts, both pasted verbatim into `index.html` `<head>`, both free: Microsoft Clarity (session recordings, click heatmaps) and Google Analytics 4 via the `gtag` snippet (traffic, sources, engagement). No SDKs, no npm wrappers.

## Custom events

Exactly two are wired in code today, both fired from `src/components/Contact/ContactForm.tsx` via `src/lib/analytics.ts`'s `trackEvent`:

- **`lead_submit`** — `{ form_location: "contact-section" }`. Fires once, only inside the EmailJS success callback, after the send resolves. Not fired on button click or on validation pass.
- **`lead_submit_error`** — `{ form_location: "contact-section" }`. Fires once, only inside the EmailJS error callback. Not fired for client-side validation failures (those aren't submission attempts — the form never reaches EmailJS).

`form_location` is currently a hardcoded constant since there's only one form on the site. If a second form is added, this should become a prop.

### Deferred: `phone_click`

Not implemented. There is no phone number anywhere in the site's UI — not a `tel:` link, not even plain text (only a plain-text email address in the footer and contact section). `phone_click` (param `contact_method`: `"call"` | `"text"`) should be wired once a real phone number with `tel:`/`sms:` links is added to the site.

## What's relied on from GA4 enhanced measurement (no code)

Outbound link clicks, file downloads, scroll depth, and average engagement time are all covered automatically by GA4's enhanced measurement, enabled by default in the `gtag('config', ...)` call. None of this is duplicated in custom code.

The site has no client-side routing (single scrolling page), so SPA pageview tracking is not applicable — GA4's default pageview on load is sufficient.

## No-PII rule and where it's enforced

No form field value (name, email, phone, business name, message text) may ever reach an analytics call — not as an event param, not as a user property, not partially.

Enforcement point: the two `trackEvent()` call sites in `ContactForm.tsx` pass only the static string literal `"contact-section"` — never `formData`, `templateParams`, the EmailJS `response`, or the EmailJS `error` object. `trackEvent`'s signature (`params?: Record<string, string>`) is a type-level backstop: any call site passing a variable instead of a literal should be treated as a red flag in review.

`trackEvent` itself (`src/lib/analytics.ts`) is a no-op if `window.gtag` isn't a function (ad blocker, or dev without `VITE_ANALYTICS_DEBUG` set) and is wrapped in `try/catch` — an analytics failure can never break a render or block a form submission.

## Why not the Firebase Analytics SDK

Firebase Analytics is GA4 underneath. Adding it would mean a second SDK, extra bundle weight, and SPA-specific init plumbing for zero additional capability beyond the `gtag` snippet already provides on this static-hosted, single-page site.
