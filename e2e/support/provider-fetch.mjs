// Loaded only in the test bridge. Keep the real Freehire client, including its
// URL construction, fetch, authorization, retries, and response parsing.
const fetchNetwork = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.origin === "https://freehire.me" && url.pathname.startsWith("/api/v1/")) {
    if (process.env.E2E_PROVIDER_URL) {
      return fetchNetwork(new URL(url.pathname + url.search, process.env.E2E_PROVIDER_URL), init);
    }
    if (url.pathname === "/api/v1/jobs/search" && init?.method === "GET"
        && !new Headers(init.headers).has("authorization")) {
      return fetchNetwork(input, init);
    }
  }
  if (url.hostname === "127.0.0.1" || url.hostname === "localhost") return fetchNetwork(input, init);
  throw new Error(`Unexpected outbound test request to ${url.origin}${url.pathname}`);
};
