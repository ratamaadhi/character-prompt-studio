// No Node imports: the browser bundle uses this too.
const TRACKING = new Set([
  "si",
  "igsh",
  "igshid",
  "fbclid",
  "gclid",
  "mibextid",
  "feature",
  "pp",
  "is_from_webapp",
  "sender_device",
  "web_id",
  "_r",
  "_t",
]);
const X_HOSTS = new Set(["x.com", "twitter.com", "mobile.twitter.com"]);

/** A complete http(s) URL without tracking or share parameters; null otherwise. */
export function cleanImportUrl(text: string): string | null {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    return null;
  }
  if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password) return null;
  const host = url.hostname.replace(/^www\./, "");
  for (const key of [...url.searchParams.keys()]) {
    // On X, "s" and "t" are share tokens; elsewhere "t" can be a timestamp (YouTube), so it stays.
    if (TRACKING.has(key) || key.startsWith("utm_") || (X_HOSTS.has(host) && (key === "s" || key === "t"))) {
      url.searchParams.delete(key);
    }
  }
  return url.href;
}

/** Readable Gallery name stem for an imported item, such as "instagram.com-DUfz70WkxKU". */
export function importStem(url: string, itemId: string): string {
  return `${new URL(url).hostname.replace(/^www\./, "")}-${itemId}`;
}
