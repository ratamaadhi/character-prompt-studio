export interface FetchOptions {
  fetch?: typeof fetch;
  signal?: AbortSignal;
}

export interface GithubRelease {
  tag_name: string;
  assets: Array<{ name: string; browser_download_url: string; digest?: string | null }>;
}

export class HttpError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`HTTP ${status}`);
    this.name = "HttpError";
    this.status = status;
  }
}

export async function requestOk(url: string, options: FetchOptions = {}): Promise<Response> {
  const response = await (options.fetch ?? fetch)(url, { signal: options.signal });
  if (!response.ok) throw new HttpError(response.status);
  return response;
}

export async function latestGithubRelease(repo: string, options?: FetchOptions): Promise<GithubRelease> {
  const release = await (await requestOk(`https://api.github.com/repos/${repo}/releases/latest`, options)).json() as GithubRelease;
  if (!release.tag_name || !Array.isArray(release.assets)) throw new Error("Invalid release metadata");
  return release;
}
