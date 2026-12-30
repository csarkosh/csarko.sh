#!/usr/bin/env node
/**
 * languages.mjs: gives the live site of games. the i18n root under which its front page stands in every language,
 * so that Hosting answers by Accept-Language. The site is shared with the games, and the engine's site tool,
 * which publishes the page, keeps every config key it does not own and can set none. So this clones the live
 * version whole, adds the key, and releases it only if nothing else differs. Once there, the key stays.
 *
 *   node fronts/languages.mjs --project <id> --site <id> [--dry-run]
 *
 * fronts/deploy.sh games runs it after the pages are published, and has extracted the tool, whose API calls it
 * uses, into fronts/.site-tool. The access token comes from gcloud.
 */

import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

export const ROOT = '/home/l';

const listed = async (api, version) => (await api.listFiles(version)).map(({ path, hash }) => `${path} ${hash}`).sort().join('\n');

/** Whether it released a new version. `api` is what the tool's createApi returns. */
export async function setLanguages({ api, site, log, dryRun = false }) {
  const live = await api.getLive(site);
  if (!live) throw new Error(`site ${site} has no live release`);
  const i18n = live.config?.i18n;
  if (i18n?.root === ROOT) {
    log(`i18n root is already ${ROOT}: nothing to change`);
    return false;
  }
  // Somebody else's: replacing it would take their languages away.
  if (i18n !== undefined) throw new Error(`the live config has another i18n: ${JSON.stringify(i18n)}; not replacing it with ${ROOT}`);
  if (dryRun) {
    log(`dry run: would release a copy of ${live.name} with i18n root ${ROOT} added to its config`);
    return false;
  }
  const files = await listed(api, live.name);
  const { name: version } = await api.clone(site, live.name, []);
  let releasing = false;
  try {
    await api.patchConfig(version, { ...live.config, i18n: { root: ROOT } });
    await api.finalize(version);
    if (await listed(api, version) !== files) throw new Error('nothing was released: the new version has other files than the live one');
    const now = await api.getLive(site);
    if (now?.name !== live.name) throw new Error('the site changed while this ran; run it again');
    releasing = true;
    await api.releaseLive(site, version, `Set i18n root ${ROOT}`);
  } catch (error) {
    let text = error.message;
    if (releasing) {
      // The release may have been made and only its answer lost. A version that is live is never deleted.
      let now;
      try {
        now = await api.getLive(site);
      } catch (lookError) {
        throw new Error(`${text}\n${version} may be live: what is live could not be read (${lookError.message}), so it was not deleted`, { cause: error });
      }
      if (now?.name === version) {
        log(`released ${version} with i18n root ${ROOT} (the answer to the release was lost: ${text})`);
        return true;
      }
    }
    try {
      await api.deleteVersion(version);
    } catch (deleteError) {
      text += `\nthe new version ${version} could not be deleted either: ${deleteError.message}`;
    }
    throw new Error(text, { cause: error });
  }
  log(`released ${version} with i18n root ${ROOT}`);
  return true;
}

// The real path, or a run through a symbolic link would quietly do nothing.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const dryRun = args.at(-1) === '--dry-run';
  const [projectFlag, project, siteFlag, site, ...rest] = dryRun ? args.slice(0, -1) : args;
  if (projectFlag !== '--project' || !project || siteFlag !== '--site' || !site || rest.length) {
    console.error('usage: node fronts/languages.mjs --project <id> --site <id> [--dry-run]');
    process.exit(2);
  }
  try {
    const { createApi } = await import('./.site-tool/tools/site/lib/api.mjs');
    const run = spawnSync('gcloud', ['auth', 'print-access-token'], { encoding: 'utf8' });
    if (run.status !== 0 || !run.stdout.trim()) throw new Error('could not get an access token from gcloud');
    const api = createApi({ fetch: globalThis.fetch, token: run.stdout.trim(), project, sleep: (ms) => delay(ms) });
    await setLanguages({ api, site, dryRun, log: (line) => console.log(line) });
  } catch (error) {
    console.error(`languages: ${error.message}`);
    process.exit(1);
  }
}
