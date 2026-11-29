// UI mask: digits represent centavos; monetary arithmetic stays string-based.
export function formatBrlCentsInput(value: string): string | null {
  const raw = value.trim().replace(/^R\$\s*/, "");
  if (!/^[\d.,\s]*$/.test(raw)) return null;
  const digits = raw.replace(/\D/g, "").replace(/^0+(?=\d)/, "");
  if (!digits) return "";
  if (digits.length > 17) return null;
  const padded = digits.padStart(3, "0");
  const whole = padded.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${whole},${padded.slice(-2)}`;
}

export function parseBrlInput(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 30) return null;
  const raw = value.trim().replace(/^R\$\s*/, "");
  if (!/^(?:0|[1-9]\d*|[1-9]\d{0,2}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(raw)) return null;
  const [whole, fraction = ""] = raw.replaceAll(".", "").split(",");
  if (whole.length > 15 || BigInt(whole + fraction.padEnd(2, "0")) <= 0n) return null;
  return `${whole}.${fraction.padEnd(2, "0")}`;
}
