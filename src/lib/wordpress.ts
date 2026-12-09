export const DEFAULT_WORDPRESS_GRAPHQL_URL =
  "https://delighted-mediumspringgreen-bat-67.hostingersite.com/graphql";

/**
 * Retired WordPress hosts. A stale build-time `NEXT_PUBLIC_WORDPRESS_API_URL`
 * can still point here, so it is skipped instead of making every request wait
 * for a dead connection.
 */
export const DEPRECATED_WORDPRESS_HOSTS = ["gray-rhinoceros-665056.hostingersite.com"];

function isDeprecatedWordpressUrl(url: string): boolean {
  return DEPRECATED_WORDPRESS_HOSTS.some((host) => url.includes(host));
}

/**
 * GraphQL endpoint used by server code.
 *
 * `WORDPRESS_API_URL` is the runtime variable. The `NEXT_PUBLIC_` variant is
 * kept for backwards compatibility with existing deploys, but it is baked in at
 * build time, so it can point at an old host after a WordPress move.
 */
export function getWordpressGraphqlUrl(): string {
  const configured =
    process.env.WORDPRESS_API_URL || process.env.NEXT_PUBLIC_WORDPRESS_API_URL;

  if (configured && !isDeprecatedWordpressUrl(configured)) {
    return configured;
  }

  return DEFAULT_WORDPRESS_GRAPHQL_URL;
}

/** WordPress root URL (the GraphQL URL without `/graphql`). */
export function getWordpressBaseUrl(): string {
  return getWordpressGraphqlUrl()
    .replace(/\/graphql\/?$/, "")
    .replace(/\/+$/, "");
}

type GraphQLResponse<T> = {
  data?: T | null;
  errors?: Array<{ message?: string }>;
};

/**
 * POST a GraphQL query to WordPress, retrying the known-good default endpoint
 * when the configured one is unreachable (for example after the site moved to
 * a new Hostinger domain).
 */
export async function postToWordpress<T = any>(
  query: string,
  variables?: Record<string, unknown>,
  options: { revalidate?: number } = {}
): Promise<T | null> {
  const payload = JSON.stringify({ query, variables });
  const urls = [getWordpressGraphqlUrl(), DEFAULT_WORDPRESS_GRAPHQL_URL].filter(
    (url, index, all) => url && all.indexOf(url) === index
  );

  for (const url of urls) {
    // Hostinger occasionally resets one request during a burst, so retry once
    // before falling through to the next endpoint.
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const response = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: payload,
          ...(options.revalidate === undefined
            ? {}
            : { next: { revalidate: options.revalidate } }),
        });

        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }

        const json = (await response.json()) as GraphQLResponse<T>;
        if (json.errors?.length) {
          console.warn("WordPress GraphQL errors:", json.errors);
          return null;
        }
        return json.data ?? null;
      } catch (error) {
        if (attempt === 2) {
          console.warn(
            `WordPress GraphQL request failed for ${url}:`,
            error instanceof Error ? error.message : error
          );
        }
      }
    }
  }

  return null;
}
