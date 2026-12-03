// The provider's URL token is opaque. Accept only its URL-safe form without
// assuming a particular hash length so SDK format changes can remain compatible.
export function validSignupConfirmationToken(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{22,256}$/.test(value);
}
