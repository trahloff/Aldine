#!/usr/bin/env node
// Every place that names the release version must agree, because none of them
// is generated from another:
//   - package.json "version" at the root and in both workspaces
//   - the ${ALDINE_VERSION:-x.y.z} default in docker-compose.yml, which is what
//     a fresh `docker compose up` pulls
//   - the same default in the README's copy-paste block (documented as the
//     compose file "verbatim")
//   - the same default for the app image in docker-compose.browser.yml, and
//     the ARG ALDINE_VERSION default of deploy/browser-tex/Dockerfile, which
//     bakes the browser TeX build into that image
//   - the literal image tags in deploy/casaos/docker-compose.yml (CasaOS does
//     not apply ${VAR:-default}) and its x-casaos version, which the app store
//     shows as the release
//   - the literal image tags in the paste-in YAML of docs/TRUENAS.md
//   - the JSON-LD "softwareVersion" on aldine.dev (site/index.html), which
//     search engines show as the current release
//   - the "Status:" line of site/llms.txt, which language models quote as the
//     current release
//   - the copy-paste compose block, the Dockerfile FROM tag and the "Applies
//     to Aldine x.y.z" line of the self-hosting guide (site/self-hosting/)
//   - CITATION.cff "version" (GitHub's "Cite this repository")
//   - server.json "version", the entry in the official MCP Registry
//     (mcp-registry.yml stamps it from the tag anyway; this keeps the file
//     honest for anyone who validates or publishes it by hand)
// With --tag vX.Y.Z (the release preflight) the tag must match too, and the
// CHANGELOG must already carry a "## [X.Y.Z]" heading.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(path.join(root, p), 'utf8');
const version = (p) => JSON.parse(read(p)).version;

const tagArg = process.argv.indexOf('--tag');
const tag = tagArg >= 0 ? process.argv[tagArg + 1] : process.env.RELEASE_TAG;

const found = [];
found.push(['package.json', version('package.json')]);
found.push(['apps/server/package.json', version('apps/server/package.json')]);
found.push(['apps/web/package.json', version('apps/web/package.json')]);

const defaultPin = /aldine-(app|compiler):\$\{ALDINE_VERSION:-([^}]+)\}/g;
const literalPin = /ghcr\.io\/trahloff\/aldine-(app|compiler):(\d[^\s"'`]*)/g;
const pinned = [
  ['docker-compose.yml', defaultPin, `<no ${'${ALDINE_VERSION:-…}'} default>`],
  ['README.md', defaultPin, `<no ${'${ALDINE_VERSION:-…}'} default>`],
  ['site/self-hosting/index.html', defaultPin, `<no ${'${ALDINE_VERSION:-…}'} default>`],
  ['deploy/casaos/docker-compose.yml', literalPin, '<no pinned image tag>'],
  ['docs/TRUENAS.md', literalPin, '<no pinned image tag>'],
];
for (const [file, pin, missing] of pinned) {
  const text = read(file);
  const seen = new Set();
  for (const m of text.matchAll(pin)) {
    if (seen.has(m[1])) continue;
    seen.add(m[1]);
    found.push([`${file} (${m[1]})`, m[2]]);
  }
  for (const image of ['app', 'compiler']) {
    if (!seen.has(image)) found.push([`${file} (${image})`, missing]);
  }
}
const browserPin = /aldine-app:\$\{ALDINE_VERSION:-([^}]+)\}/.exec(read('docker-compose.browser.yml'));
found.push(['docker-compose.browser.yml (app)', browserPin ? browserPin[1] : `<no ${'${ALDINE_VERSION:-…}'} default>`]);
const bakedPin = /^ARG ALDINE_VERSION=(\S+)$/m.exec(read('deploy/browser-tex/Dockerfile'));
found.push(['deploy/browser-tex/Dockerfile (ARG ALDINE_VERSION)', bakedPin ? bakedPin[1] : '<no ARG ALDINE_VERSION default>']);
const runnerPin = /aldine-runner:\$\{ALDINE_VERSION:-([^}]+)\}/.exec(read('deploy/docker-compose.runner.yml'));
found.push(['deploy/docker-compose.runner.yml (runner)', runnerPin ? runnerPin[1] : `<no ${'${ALDINE_VERSION:-…}'} default>`]);
const casaVersion = /^ {2}version: "([^"]+)"$/m.exec(read('deploy/casaos/docker-compose.yml'));
found.push(['deploy/casaos/docker-compose.yml (x-casaos version)', casaVersion ? casaVersion[1] : '<no x-casaos version>']);
const siteVersion = /"softwareVersion": "([^"]+)"/.exec(read('site/index.html'));
found.push(['site/index.html (softwareVersion)', siteVersion ? siteVersion[1] : '<no softwareVersion>']);
const guide = read('site/self-hosting/index.html');
const guideFrom = /FROM ghcr\.io\/trahloff\/aldine-compiler:(\d[^\s<]*)/.exec(guide);
found.push(['site/self-hosting/index.html (FROM)', guideFrom ? guideFrom[1] : '<no FROM tag>']);
const guideApplies = /Applies to Aldine (\d+\.\d+\.\d+)/.exec(guide);
found.push(['site/self-hosting/index.html (Applies to)', guideApplies ? guideApplies[1] : '<no "Applies to" line>']);
const llmsVersion = /^Status: (\S+) \(/m.exec(read('site/llms.txt'));
found.push(['site/llms.txt (Status)', llmsVersion ? llmsVersion[1] : '<no Status: line>']);
found.push(['server.json', version('server.json')]);
const citeVersion = /^version: (\S+)$/m.exec(read('CITATION.cff'));
found.push(['CITATION.cff (version)', citeVersion ? citeVersion[1] : '<no version: line>']);

const expected = found[0][1];
const problems = found.filter(([, v]) => v !== expected).map(([where, v]) => `${where}: ${v}`);

if (tag) {
  const m = /^v(\d+\.\d+\.\d+)$/.exec(tag);
  if (!m) problems.push(`tag ${tag}: not of the form vX.Y.Z`);
  else if (m[1] !== expected) problems.push(`tag ${tag}: version differs`);
  if (m && !read('CHANGELOG.md').includes(`## [${m[1]}]`)) problems.push(`CHANGELOG.md: no "## [${m[1]}]" heading`);
}

if (problems.length) {
  console.error(`check-release-pins: expected every pin to be ${expected} (from package.json), but:`);
  for (const p of problems) console.error(`  - ${p}`);
  console.error('Fix: npm pkg set version=X.Y.Z --workspaces --include-workspace-root, then update the compose default (also in deploy/docker-compose.runner.yml and docker-compose.browser.yml, and ARG ALDINE_VERSION in deploy/browser-tex/Dockerfile), the README block, the image tags and x-casaos version in deploy/casaos/docker-compose.yml, the image tags in docs/TRUENAS.md, softwareVersion (with dateModified) in site/index.html, the Status: line in site/llms.txt, the compose block, FROM tag and "Applies to" line in site/self-hosting/index.html, and "version" in server.json.');
  process.exit(1);
}
console.log(`check-release-pins: all ${found.length} pins say ${expected}${tag ? `, tag ${tag} matches` : ''}`);
