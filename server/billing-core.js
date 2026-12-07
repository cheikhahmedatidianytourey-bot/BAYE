// BAYE Billing Core foundation: deterministic country/currency and price rules.
// Payment capture and admin authorization are intentionally implemented separately.
export const SUPPORTED_CURRENCIES = Object.freeze({
  USD: 2, EUR: 2, XOF: 0, GBP: 2, CAD: 2, CHF: 2, MAD: 2, NGN: 2, GHS: 2,
});

export const COUNTRY_CURRENCY = Object.freeze({
  US: "USD", FR: "EUR", DE: "EUR", ES: "EUR", IT: "EUR", PT: "EUR",
  BE: "EUR", NL: "EUR", LU: "EUR", IE: "EUR", AT: "EUR", FI: "EUR",
  SN: "XOF", CI: "XOF", BJ: "XOF", BF: "XOF", GW: "XOF", ML: "XOF",
  NE: "XOF", TG: "XOF",
  GB: "GBP", CA: "CAD", CH: "CHF", MA: "MAD", NG: "NGN", GH: "GHS",
});

export const BILLING_PLAN_IDS = Object.freeze(["free", "plus", "pro", "ultra"]);

export class BillingConfigurationError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "BillingConfigurationError";
    this.code = code;
  }
}

export function resolveBillingContext({ billingCountry, preferredCurrency = null } = {}) {
  if (typeof billingCountry !== "string" || !/^[A-Za-z]{2}$/.test(billingCountry)) {
    throw new BillingConfigurationError("INVALID_BILLING_COUNTRY", "A valid ISO 3166-1 alpha-2 billing country is required.");
  }
  const country = billingCountry.toUpperCase();
  const countryCurrency = COUNTRY_CURRENCY[country];
  if (!countryCurrency) {
    throw new BillingConfigurationError("COUNTRY_CURRENCY_UNCONFIGURED", "No automatic currency is configured for this billing country.");
  }
  if (preferredCurrency == null || preferredCurrency === "") {
    return Object.freeze({ country, currency: countryCurrency, source: "country_default" });
  }
  if (typeof preferredCurrency !== "string") {
    throw new BillingConfigurationError("UNSUPPORTED_CURRENCY", "The selected currency is not supported.");
  }
  const currency = preferredCurrency.toUpperCase();
  if (!Object.hasOwn(SUPPORTED_CURRENCIES, currency)) {
    throw new BillingConfigurationError("UNSUPPORTED_CURRENCY", "The selected currency is not supported.");
  }
  return Object.freeze({ country, currency, source: currency === countryCurrency ? "country_default" : "user_selection" });
}

export function validatePrice({ planId, country, currency, amountMinor, interval = "month" } = {}) {
  if (!BILLING_PLAN_IDS.includes(planId)) throw new BillingConfigurationError("UNKNOWN_PLAN", "Unknown subscription plan.");
  if (typeof country !== "string" || !/^[A-Z]{2}$/.test(country)) throw new BillingConfigurationError("INVALID_BILLING_COUNTRY", "Invalid billing country.");
  if (!Object.hasOwn(SUPPORTED_CURRENCIES, currency)) throw new BillingConfigurationError("UNSUPPORTED_CURRENCY", "Unsupported currency.");
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 0) throw new BillingConfigurationError("INVALID_PRICE", "Price must be a non-negative safe integer in minor currency units.");
  if (interval !== "month" && interval !== "year") throw new BillingConfigurationError("INVALID_BILLING_INTERVAL", "Unsupported billing interval.");
  if (planId !== "free" && amountMinor === 0) throw new BillingConfigurationError("ZERO_PAID_PLAN_PRICE", "Paid plans must have a positive configured price.");
  if (planId === "free" && amountMinor !== 0) throw new BillingConfigurationError("FREE_PLAN_PRICE", "The Free plan must remain free.");
  return Object.freeze({ planId, country, currency, amountMinor, interval });
}

export function findPlanPrice(prices, { planId, country, currency, at = new Date() } = {}) {
  if (!Array.isArray(prices)) throw new BillingConfigurationError("INVALID_PRICE_CATALOG", "Price catalog must be an array.");
  const instant = new Date(at).getTime();
  if (!Number.isFinite(instant)) throw new BillingConfigurationError("INVALID_EFFECTIVE_DATE", "Invalid price lookup date.");
  const matches = prices.filter((price) =>
    price?.planId === planId &&
    price?.country === country &&
    price?.currency === currency &&
    price?.active === true &&
    Number.isSafeInteger(price.amountMinor) &&
    price.amountMinor >= 0 &&
    new Date(price.effectiveAt).getTime() <= instant
  );
  matches.sort((a, b) => new Date(b.effectiveAt).getTime() - new Date(a.effectiveAt).getTime());
  return matches[0] ? Object.freeze({ ...matches[0] }) : null;
}

export function formatBillingAmount(amountMinor, currency, locale = "en") {
  const digits = SUPPORTED_CURRENCIES[currency];
  if (digits === undefined || !Number.isSafeInteger(amountMinor)) {
    throw new BillingConfigurationError("INVALID_MONEY_AMOUNT", "Invalid amount or unsupported currency.");
  }
  return new Intl.NumberFormat(locale, { style: "currency", currency, minimumFractionDigits: digits, maximumFractionDigits: digits })
    .format(amountMinor / (10 ** digits));
}
