// Dev and holdout agreements.

/** Prompt changes are tuned on dev agreements only; holdout agreements are scored, never inspected. */
export const SPLIT: Record<string, "dev" | "holdout"> = {
  "st-joe__fcm": "dev",
  "st-joe__ftc": "dev",
  "greenlight__dme": "dev",
  "fgl__blackstone": "dev",
  "third-point__partnership": "dev",
  "third-point__tpoc": "dev",
  "athene__aem": "holdout",
  "onebeacon__prospector": "holdout",
  "watford__hps-2018-ar": "holdout",
  "watford__hps-investment-account": "holdout",
};
