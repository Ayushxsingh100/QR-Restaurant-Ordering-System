import { readFileSync, writeFileSync } from 'node:fs';

const output = JSON.parse(readFileSync(0, 'utf8'));
if (output.error) throw new Error(output.error.message);
const entries = Object.entries(output).flatMap(([license, packages]) =>
  packages.flatMap(({ name, versions }) =>
    versions.map((version) => ({ name, version, license })),
  ),
);
entries.sort(
  (left, right) =>
    left.name.localeCompare(right.name) ||
    left.version.localeCompare(right.version),
);
writeFileSync(
  'docs/dependency-licenses.json',
  JSON.stringify(entries, null, 2) + '\n',
);
