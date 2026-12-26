// Recognises "the subscription's quota is used up" in what an agent reports. The wording comes from the
// programs themselves (codex 0.180, agy 1.6.4) and the OpenAI API; none of them gives a code we can read.

import { translate, type Locale } from "../locale.ts";
import { RunnerError } from "./types.ts";

const QUOTA_PATTERN =
  /usage limit|(?<!dis[ck] )quota (?:has been )?(?:exceeded|reached|exhausted|limit)|(?:exhausted|exceeded) your (?:current )?(?:quota|capacity)|out of (?:quota|(?:ai )?credits)|prepaid balance is insufficient|RESOURCE_EXHAUSTED|insufficient_quota/i;
const RESET_PATTERN = /\b(?:resets(?: at| in| on)?|try again (?:at|in))\s+([^.\n"]{2,40})/i;

export function isQuotaText(text: string): boolean {
  return QUOTA_PATTERN.test(text);
}

/** Turns a failure caused by a used-up quota into a `quota` error that says so; returns any other error unchanged. */
export function withQuotaKind(error: RunnerError, use: "analysis" | "image" = "analysis"): RunnerError {
  const text = `${error.message}\n${error.detail ?? ""}`;
  if (error.kind !== "runner-failed" || !isQuotaText(text)) return error;
  const reset = RESET_PATTERN.exec(text)?.[1]?.trim();
  const say = (locale: Locale) =>
    [
      use === "image"
        ? translate(locale, "Kuota Codex untuk membuat gambar sudah habis.", "Your Codex quota for images is used up.")
        : translate(locale, "Kuota agent ini sudah habis.", "This agent's quota is used up."),
      reset ? translate(locale, `Terisi lagi: ${reset}.`, `Resets: ${reset}.`) : translate(locale, "Tunggu sampai kuotanya terisi lagi.", "Wait until it resets."),
      ...(use === "analysis" ? [translate(locale, "Kamu juga bisa memilih agent lain di bilah atas.", "You can also choose another agent in the top bar.")] : []),
    ].join(" ");
  return new RunnerError(error.runner, "quota", say("en"), { ...(error.detail ? { detail: error.detail } : {}), cause: error, indonesianMessage: say("id") });
}
