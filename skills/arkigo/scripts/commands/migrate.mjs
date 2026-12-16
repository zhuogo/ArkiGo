import { existsSync } from 'node:fs';
import { initialize, ruleEntries } from './init.mjs';
import { project } from '../lib/paths.mjs';
import { checkDestination, checkFormat } from '../lib/store.mjs';
import { assertDesign, loadDesign } from '../lib/validate.mjs';
import { readJson, withLock } from '../lib/io.mjs';
import { revision } from '../lib/design.mjs';
import { regeneratePage } from '../lib/render-page.mjs';

export const flags = { 'dry-run': 0, 'no-rules': 0 };

export default function migrate(options) {
  const locations = project(options);
  return withLock(locations.dir, async () => {
    const legacy = existsSync(locations.legacy);
    if (legacy) checkDestination(locations);
    const design = legacy ? readJson(locations.legacy) : loadDesign(locations);
    checkFormat(design);
    assertDesign(design, locations);
    const rev = revision(design);
    const result = { ok: true, rev, objects: design.objects.length, migrated: false };
    if (options['dry-run']) return { ...result, dryRun: true, required: legacy };
    if (legacy) {
      const rules = options['no-rules'] ? [] : ruleEntries(locations, true);
      // Keep the original, including optional empty fields, until every new file is published.
      initialize(locations, design, [...rules, { path: locations.legacy, remove: true }]);
      result.migrated = true;
    }
    if (legacy || !existsSync(locations.page)) result.page = await regeneratePage(locations, { design, rev });
    return result;
  });
}
