type Environment = Record<string, string | undefined>;

function stripeCredentials(env: Environment) {
  const liveKey = env.REX_LIVE_STRIPE_SECRET_KEY?.trim();
  const liveWebhook = env.REX_LIVE_STRIPE_WEBHOOK_SECRET?.trim();
  // Switch the pair together: never verify live events with the old test secret.
  if (env.STRIPE_BILLING_MODE === "live" && (liveKey || liveWebhook)) {
    return { key: liveKey, webhook: liveWebhook, managed: true };
  }
  return {
    key: env.STRIPE_SECRET_KEY?.trim(),
    webhook: env.STRIPE_WEBHOOK_SECRET?.trim(),
    managed: false,
  };
}

export function inspectStripeConfig(env: Environment) {
  const { key, webhook } = stripeCredentials(env);
  const mode = /^(?:sk|rk)_(test|live)_[A-Za-z0-9]+$/.exec(key ?? "")?.[1];
  return {
    enabled: env.STRIPE_BILLING_ENABLED === "true",
    key: mode ?? (key?.startsWith("pk_") ? "publishable" : key ? "invalid" : "missing"),
    modeMatches: Boolean(mode && env.STRIPE_BILLING_MODE === mode),
    webhook: /^whsec_[A-Za-z0-9_-]+$/.test(webhook ?? ""),
  };
}

export function readStripeConfig(env: Environment) {
  const status = inspectStripeConfig(env);
  const { key, webhook, managed } = stripeCredentials(env);
  if (!key || !status.enabled || !status.modeMatches || (managed && !status.webhook)) return null;
  return {
    key,
    live: status.key === "live",
    webhook: status.webhook ? webhook! : null,
  };
}
