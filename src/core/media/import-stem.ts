// No Node imports: the browser bundle uses this too.
/** Readable Gallery name stem for an imported item, such as "instagram.com-DUfz70WkxKU". */
export function importStem(url: string, itemId: string): string {
  return `${new URL(url).hostname.replace(/^www\./, "")}-${itemId}`;
}
