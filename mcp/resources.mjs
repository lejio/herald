import { bridgeFetch } from "./client.mjs";

function textResource(uri, name, description, read) {
  return { uri, name, description, mimeType: "application/json", read };
}

export function registerResources(server) {
  const resources = [
    textResource(
      "project-x://context",
      "UI context",
      "Live page route, apply fields/focus, and connection status",
      async () => bridgeFetch("/api/ui/context"),
    ),
    textResource(
      "project-x://health",
      "Bridge health",
      "Bridge health, paths, and active scan",
      async () => bridgeFetch("/api/health"),
    ),
    textResource(
      "project-x://scan/active",
      "Active scan",
      "Currently running scan session",
      async () => bridgeFetch("/api/scan/active"),
    ),
  ];

  for (const r of resources) {
    server.registerResource(
      r.name,
      r.uri,
      {
        description: r.description,
        mimeType: r.mimeType,
      },
      async (uri) => {
        try {
          const data = await r.read();
          return {
            contents: [
              {
                uri: String(uri),
                mimeType: "application/json",
                text: JSON.stringify(data, null, 2),
              },
            ],
          };
        } catch (err) {
          return {
            contents: [
              {
                uri: String(uri),
                mimeType: "application/json",
                text: JSON.stringify(
                  { error: err?.message || String(err), code: err?.code },
                  null,
                  2,
                ),
              },
            ],
          };
        }
      },
    );
  }
}
