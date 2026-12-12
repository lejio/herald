import { registerMetaTools } from "./meta.mjs";
import { registerJobTools } from "./jobs.mjs";
import { registerScanTools } from "./scans.mjs";
import { registerSourceTools } from "./sources.mjs";
import { registerProfileTools } from "./profile.mjs";
import { registerApplyTools } from "./apply.mjs";
import { registerSettingsTools } from "./settings.mjs";
import { registerHelpTools } from "./help.mjs";
import { buildToolCatalog } from "../enrich.mjs";

export function registerAllTools(server) {
  registerMetaTools(server);
  registerJobTools(server);
  registerScanTools(server);
  registerSourceTools(server);
  registerProfileTools(server);
  registerApplyTools(server);
  registerSettingsTools(server);
  // After other tools exist so the catalog can list them; enrich runs in server.mjs.
  registerHelpTools(server, () => buildToolCatalog(server));
}
