import { SITE_ORIGIN } from "@/config/site";

export const INDEXNOW_ENDPOINT = "https://api.indexnow.org/indexnow";
const MAX_URLS_PER_REQUEST = 100;
const ALLOWED_PATH = /^\/(?:product\/[A-Za-z0-9][A-Za-z0-9._~-]{0,180}|iphones|accessories|shop)$/;

export type IndexNowResult = { submitted: boolean; status?: number; reason?: string };

export function getIndexNowKey(env: NodeJS.ProcessEnv = process.env): string | null {
  const key = env.INDEXNOW_KEY?.trim() || "";
  return /^[A-Za-z0-9-]{8,128}$/.test(key) ? key : null;
}

export function canonicalIndexNowUrls(paths: unknown[]): string[] {
  return [...new Set(paths.filter((path): path is string => typeof path === "string")
    .map((path) => path.trim())
    .filter((path) => ALLOWED_PATH.test(path))
    .map((path) => new URL(path, SITE_ORIGIN).href))].slice(0, MAX_URLS_PER_REQUEST);
}

export async function submitIndexNow(
  paths: unknown[],
  options: { env?: NodeJS.ProcessEnv; fetcher?: typeof fetch; sleep?: (ms: number) => Promise<void> } = {},
): Promise<IndexNowResult> {
  const env = options.env ?? process.env;
  if (env.NODE_ENV !== "production" || env.VERCEL_ENV !== "production" || env.INDEXNOW_ENABLED !== "true" || env.INDEXNOW_APPROVED !== "true") {
    return { submitted: false, reason: "disabled" };
  }
  const key = getIndexNowKey(env);
  const urls = canonicalIndexNowUrls(paths);
  if (!key || !urls.length) return { submitted: false, reason: "missing-config-or-valid-urls" };

  const fetcher = options.fetcher ?? fetch;
  const sleep = options.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetcher(INDEXNOW_ENDPOINT, {
        method: "POST",
        headers: { "content-type": "application/json; charset=utf-8" },
        body: JSON.stringify({ host: new URL(SITE_ORIGIN).host, key, keyLocation: `${SITE_ORIGIN}/${key}.txt`, urlList: urls }),
        signal: AbortSignal.timeout(3500),
      });
      if (response.status === 200 || response.status === 202) return { submitted: true, status: response.status };
      if (response.status !== 429 && response.status < 500) return { submitted: false, status: response.status, reason: "rejected" };
      if (attempt === 1) return { submitted: false, status: response.status, reason: "temporary-failure" };
      const retryHeader = response.headers.get("retry-after");
      const retrySeconds = Number(retryHeader);
      const retryDateMs = retryHeader ? Date.parse(retryHeader) - Date.now() : 0;
      const retryDelay = Number.isFinite(retrySeconds) && retrySeconds > 0 ? retrySeconds * 1000 : retryDateMs > 0 ? retryDateMs : 500 * (attempt + 1);
      await sleep(Math.min(1500, Math.max(250, retryDelay)));
    } catch {
      if (attempt === 1) return { submitted: false, reason: "network-failure" };
      await sleep(500 * (attempt + 1));
    }
  }
  return { submitted: false, reason: "temporary-failure" };
}
