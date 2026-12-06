import assert from "node:assert/strict";
import test from "node:test";
import { readStripeConfig } from "../src/lib/billing/stripe-config.ts";

const base = {
  STRIPE_BILLING_ENABLED: "true",
  STRIPE_BILLING_MODE: "test",
  STRIPE_SECRET_KEY: "sk_test_Synthetic",
  STRIPE_WEBHOOK_SECRET: "whsec_SyntheticTest",
  REX_LIVE_STRIPE_SECRET_KEY: "rk_live_Synthetic",
  REX_LIVE_STRIPE_WEBHOOK_SECRET: "whsec_SyntheticLive",
};

test("test mode retains only sandbox credentials", () => {
  assert.deepEqual(readStripeConfig(base), {
    key: "sk_test_Synthetic", live: false, webhook: "whsec_SyntheticTest",
  });
});

test("managed live credentials switch together", () => {
  const live = { ...base, STRIPE_BILLING_MODE: "live" };
  assert.deepEqual(readStripeConfig(live), {
    key: "rk_live_Synthetic", live: true, webhook: "whsec_SyntheticLive",
  });
  assert.equal(readStripeConfig({ ...live, REX_LIVE_STRIPE_WEBHOOK_SECRET: undefined }), null);
  assert.equal(readStripeConfig({ ...live, REX_LIVE_STRIPE_SECRET_KEY: undefined }), null);
  assert.equal(readStripeConfig({ ...live, REX_LIVE_STRIPE_SECRET_KEY: "rk_test_Synthetic" }), null);
  assert.equal(readStripeConfig({ ...live, STRIPE_BILLING_ENABLED: "false" }), null);
});

test("a manually configured live account still works", () => {
  assert.equal(readStripeConfig({
    STRIPE_BILLING_ENABLED: "true", STRIPE_BILLING_MODE: "live",
    STRIPE_SECRET_KEY: "sk_live_Legacy", STRIPE_WEBHOOK_SECRET: "whsec_Legacy",
  })?.live, true);
});
