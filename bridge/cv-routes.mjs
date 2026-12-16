/**
 * HTTP routes for the master CV and the CV studio. Kept out of server.mjs so
 * the router there stays a thin switch. Returns true when it handled the
 * request.
 */

import { getCvText } from "./assistant/cv-text.mjs";
import { buildCv, rebuildCv, saveGeneratedCv, staleCvIds } from "./cv-build.mjs";
import { importMasterFromCv } from "./cv-import.mjs";
import { isMasterEmpty, masterRev, normalizeMaster, readMaster, seedMasterFromProfile, writeMaster } from "./cv-master.mjs";
import { defaultRecipe } from "./cv-recipe.mjs";
import { listCvs } from "./cvs.mjs";
import { getEvaluateSettings } from "./evaluate.mjs";
import { getProfile } from "./profile.mjs";

async function masterState() {
  const { master, exists } = await readMaster();
  const effective = exists ? master : seedMasterFromProfile(getProfile());
  return { master: effective, exists, rev: masterRev(effective) };
}

/**
 * @param {{ req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse, path: string, readJson: (req: any) => Promise<any>, send: (res: any, status: number, body: any) => void }} ctx
 */
export async function handleCvStudio({ req, res, path, readJson, send }) {
  const method = req.method;

  if (path === "/api/cv/master") {
    if (method === "GET") {
      const state = await masterState();
      send(res, 200, { ...state, recipe: defaultRecipe(getProfile()) });
      return true;
    }
    if (method === "PUT") {
      const body = await readJson(req);
      const master = await writeMaster(body?.master ?? body);
      const rev = masterRev(master);
      send(res, 200, { master, exists: true, rev, staleIds: staleCvIds(await listCvs(), master) });
      return true;
    }
  }

  if (method === "POST" && path === "/api/cv/master/import") {
    const body = await readJson(req);
    const result = await importMasterFromCv({
      cvId: typeof body?.cvId === "string" ? body.cvId : undefined,
      getText: getCvText,
      getSettings: getEvaluateSettings,
    });
    send(res, 200, result);
    return true;
  }

  // Build without saving: the studio's live preview and the "download" button.
  if (method === "POST" && path === "/api/cv/preview") {
    const body = await readJson(req);
    const stored = await masterState();
    const master = body?.master ? normalizeMaster(body.master) : stored.master;
    const built = await buildCv({ profile: getProfile(), master, recipe: body?.recipe });
    send(res, 200, { pdfBase64: built.pdf.toString("base64"), report: built.report, recipe: built.recipe, sourceRev: built.sourceRev });
    return true;
  }

  if (method === "POST" && path === "/api/cv/save") {
    const body = await readJson(req);
    const stored = await masterState();
    if (isMasterEmpty(stored.master)) {
      send(res, 400, { error: "Add your experience, education or skills to the master CV first." });
      return true;
    }
    // Saving builds from the stored master, so the saved CV and its recorded
    // revision always agree.
    const result = await saveGeneratedCv({
      profile: getProfile(),
      master: stored.master,
      recipe: body?.recipe,
      label: body?.label,
      favourite: body?.favourite,
      makeDefault: body?.makeDefault === true,
      replaceId: typeof body?.replaceId === "string" ? body.replaceId : undefined,
      expectedSourceRev: typeof body?.expectedSourceRev === "string" ? body.expectedSourceRev : undefined,
    });
    send(res, 200, { ...result, cvs: await listCvs() });
    return true;
  }

  const rebuild = path.match(/^\/api\/profile\/cvs\/([^/]+)\/rebuild$/);
  if (method === "POST" && rebuild) {
    const stored = await masterState();
    send(res, 200, await rebuildCv(decodeURIComponent(rebuild[1]), { profile: getProfile(), master: stored.master }));
    return true;
  }

  return false;
}
