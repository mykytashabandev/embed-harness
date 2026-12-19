import type { Subject } from './runs/measure.ts';

// Install snippets as each vendor's docs show them, with public test keys only, so anyone can
// rerun the numbers without an account. Checked 2026-12-19.
export const SUBJECTS = {
  // https://docs.stripe.com/js/including : script in <head>, then Stripe(publishableKey).
  // pk_test_TYooMQauvdEDq54NiTphI7jx is the sample key from Stripe's own docs.
  stripe: {
    src: 'https://js.stripe.com/v3/',
    position: 'head-sync',
    html: [
      '<script src="https://js.stripe.com/v3/"></script>',
      "<script>window.stripe = Stripe('pk_test_TYooMQauvdEDq54NiTphI7jx');</script>",
    ].join(''),
  },
  // https://docs.sentry.io/platforms/javascript/install/cdn/ : bundle in <head> before other
  // scripts, then Sentry.init with tracing. The DSN is a placeholder: events go nowhere real.
  sentry: {
    src: 'https://browser.sentry-cdn.com/11.28.0/bundle.tracing.min.js',
    position: 'head-sync',
    html: [
      '<script src="https://browser.sentry-cdn.com/11.28.0/bundle.tracing.min.js" crossorigin="anonymous"></script>',
      '<script>Sentry.init({ dsn: "https://public@o0.ingest.sentry.io/0", integrations: [Sentry.browserTracingIntegration()], tracesSampleRate: 1.0 });</script>',
    ].join(''),
  },
  // https://developers.google.com/recaptcha/docs/display : api.js async defer + a g-recaptcha
  // div. 6LeIx... is Google's documented v2 test site key (always passes).
  recaptcha: {
    src: 'https://www.google.com/recaptcha/api.js',
    position: 'body-end',
    html: [
      '<div class="g-recaptcha" data-sitekey="6LeIxAcTAAAAAJcZVRqyHh71UMIEGNQ_MXjiZKhI"></div>',
      '<script src="https://www.google.com/recaptcha/api.js" async defer></script>',
    ].join(''),
  },
  // https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/ : api.js
  // async defer + a cf-turnstile div. 1x000...AA is Cloudflare's documented always-pass key.
  turnstile: {
    src: 'https://challenges.cloudflare.com/turnstile/v0/api.js',
    position: 'body-end',
    html: [
      '<div class="cf-turnstile" data-sitekey="1x00000000000000000000AA"></div>',
      '<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>',
    ].join(''),
  },
  // The YouTube "Share > Embed" iframe as the site generates it (no loading="lazy").
  youtube: {
    src: 'https://www.youtube.com/embed/jNQXAC9IVRw',
    position: 'body-end',
    html: '<iframe width="560" height="315" src="https://www.youtube.com/embed/jNQXAC9IVRw" title="YouTube video player" frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>',
  },
} satisfies Record<string, Omit<Subject, 'name'>>;

export type SubjectName = keyof typeof SUBJECTS;

export const isSubjectName = (n: string): n is SubjectName => n in SUBJECTS;
