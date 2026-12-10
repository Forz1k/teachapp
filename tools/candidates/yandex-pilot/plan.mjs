// Offline only. Produces a review document, not a workflow or an apply script.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const folderName = 'teachapp-13-pilot';
const functionName = 'teachapp-13-private-probe';
const id = /^[a-z0-9]{20}$/;
const sourceFiles = ['index.js', 'package.json'];
const fileHashes = Object.fromEntries(sourceFiles.map(name => [
  name, createHash('sha256').update(readFileSync(new URL(name, import.meta.url))).digest('hex')
]));

export function reviewPrivateProbe({productionFolderId, pilotFolder, commit} = {}) {
  if (!id.test(productionFolderId ?? '') || !id.test(pilotFolder?.id ?? '') ||
      pilotFolder.id === productionFolderId || pilotFolder.name !== folderName ||
      pilotFolder.status !== 'ACTIVE' || !/^[a-f0-9]{40}$/.test(commit ?? '')) {
    throw new Error('Expected distinct active teachapp-13-pilot folder and full commit SHA');
  }
  return {
    mode: 'review-only',
    sourceCommit: commit,
    sourceSha256: fileHashes,
    creates: [{
      service: 'Cloud Functions',
      kind: 'private synthetic probe',
      request: {folderId: pilotFolder.id, name: functionName},
      version: {
        runtime: 'nodejs22',
        entrypoint: 'index.handler',
        resources: {memory: '268435456'},
        executionTimeout: '3s',
        tags: ['private-probe'],
        sourceFiles: [...sourceFiles]
      }
    }],
    createsPublicIngress: false,
    changesIam: false,
    usesNetwork: false,
    usesRealData: false
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [, , folderFile, productionFolderId, commit, ...extra] = process.argv;
  try {
    if (!folderFile || extra.length) throw new Error('Usage: plan.mjs FOLDER_JSON PRODUCTION_ID COMMIT_SHA');
    console.log(JSON.stringify(reviewPrivateProbe({
      pilotFolder: JSON.parse(readFileSync(folderFile, 'utf8')), productionFolderId, commit
    }), null, 2));
  } catch {
    // No raw metadata, IDs or error stack in validation failures.
    console.error('Cannot produce private probe plan. Check folder metadata and inputs.');
    process.exitCode = 1;
  }
}
