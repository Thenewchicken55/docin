import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const scenario = process.env.NATIVE_SCENARIO;
const snapshotPath = resolve(
  process.env.NATIVE_SNAPSHOT_PATH ?? 'e2e-native/artifacts/legacy-snapshot.json',
);

async function clickAction(action) {
  await $(`[data-action="${action}"]`).click();
}

async function getStatus() {
  return $('#status').getText();
}

async function getWorkspace() {
  const state = await $('#workspace').getText();
  return JSON.parse(state);
}

async function setSnapshot(serialized) {
  await browser.execute((value) => {
    const input = document.querySelector('#snapshot');
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, serialized);
}

function readSnapshot() {
  return readFileSync(snapshotPath, 'utf8');
}

function expectedLegacyWorkspace() {
  return {
    files: [
      {
        path: 'docs/guide.md',
        name: 'guide.md',
        content: '# Synthetic guide\n\nLegacy workspace content.',
      },
      {
        path: 'docs/unsaved.md',
        name: 'unsaved.md',
        content: '# Unsaved draft\n\nThis content was never saved to a project folder.',
      },
      {
        path: 'docs/notes.txt',
        name: 'notes.txt',
        content: 'Plain text stays plain.\nSecond line.',
      },
    ],
    selectedPath: 'docs/unsaved.md',
    compositionPaths: ['docs/guide.md'],
    projectName: 'Synthetic legacy workspace',
    editorMode: 'split',
    theme: 'light',
    fontSize: 18,
    showLineNumbers: true,
    wordWrap: false,
    autoSave: true,
    lastSaved: 1798765432100,
    dirtyPaths: ['docs/unsaved.md'],
    pendingDeletions: ['docs/removed.md'],
    savedAtByPath: { 'docs/guide.md': 1798765430000 },
    isDirty: true,
  };
}

describe('isolated native identity migration fixture', () => {
  before(async () => {
    await $('body[data-ready="true"]').waitForExist();
  });

  it(`runs the ${scenario} synthetic profile scenario`, async () => {
    assert.ok(scenario, 'NATIVE_SCENARIO must select a bounded migration phase');

    if (scenario === 'legacy-seed') {
      await clickAction('seed-legacy');
      assert.deepEqual(await getWorkspace(), expectedLegacyWorkspace());
      await clickAction('export');
      mkdirSync(dirname(snapshotPath), { recursive: true });
      writeFileSync(snapshotPath, await $('#snapshot').getValue(), 'utf8');
      assert.match(await getStatus(), /snapshot exported/i);
      return;
    }

    if (scenario === 'legacy-relaunch') {
      assert.deepEqual(await getWorkspace(), expectedLegacyWorkspace());
      await clickAction('export');
      mkdirSync(dirname(snapshotPath), { recursive: true });
      writeFileSync(snapshotPath, await $('#snapshot').getValue(), 'utf8');
      return;
    }

    if (scenario === 'proposed-clean') {
      assert.equal(await getWorkspace(), null, 'proposed ID must not inherit legacy browser storage');
      assert.match(await getStatus(), /fixture ready/i);
      return;
    }

    if (scenario === 'proposed-existing') {
      assert.equal(await getWorkspace(), null);
      await clickAction('seed-target');
      const beforeImport = await getWorkspace();
      await setSnapshot(readSnapshot());
      await clickAction('import');
      assert.match(await getStatus(), /proposed-id data already exists/i);
      assert.deepEqual(await getWorkspace(), beforeImport);
      return;
    }

    if (scenario === 'proposed-existing-relaunch') {
      const existing = await getWorkspace();
      assert.equal(existing?.projectName, 'Existing proposed-ID workspace');
      assert.equal(
        existing.files[0]?.content,
        '# Existing proposed-ID data\n\nThis must not be overwritten.',
      );
      await clickAction('clear-fixture');
      assert.equal(await getWorkspace(), null);
      return;
    }

    if (scenario === 'handoff-stage-interruption') {
      assert.equal(await getWorkspace(), null);
      await setSnapshot(readSnapshot());
      await clickAction('interrupt-stage');
      assert.match(await getStatus(), /interrupted after staging/i);
      assert.equal(await getWorkspace(), null);
      return;
    }

    if (scenario === 'handoff-commit-interruption') {
      assert.equal(await getWorkspace(), null);
      await clickAction('interrupt-commit');
      assert.match(await getStatus(), /interrupted after workspace write/i);
      assert.deepEqual(await getWorkspace(), expectedLegacyWorkspace());
      return;
    }

    if (scenario === 'handoff-retry') {
      assert.deepEqual(await getWorkspace(), expectedLegacyWorkspace());
      await clickAction('retry');
      assert.match(await getStatus(), /recovered interrupted handoff/i);
      assert.deepEqual(await getWorkspace(), expectedLegacyWorkspace());
      await setSnapshot(readSnapshot());
      await clickAction('import');
      assert.match(await getStatus(), /already imported.*idempotent/i);
      assert.deepEqual(await getWorkspace(), expectedLegacyWorkspace());

      await clickAction('bad-malformed');
      assert.match(await getStatus(), /malformed json/i);
      assert.deepEqual(await getWorkspace(), expectedLegacyWorkspace());
      await clickAction('bad-older');
      assert.match(await getStatus(), /older than this fixture supports/i);
      assert.deepEqual(await getWorkspace(), expectedLegacyWorkspace());
      await clickAction('bad-oversized');
      assert.match(await getStatus(), /bounded handoff size/i);
      assert.deepEqual(await getWorkspace(), expectedLegacyWorkspace());
      await clickAction('bad-file-oversize');
      assert.match(await getStatus(), /per-file size limit/i);
      assert.deepEqual(await getWorkspace(), expectedLegacyWorkspace());
      await clickAction('bad-file-count');
      assert.match(await getStatus(), /document count/i);
      assert.deepEqual(await getWorkspace(), expectedLegacyWorkspace());
      await clickAction('bad-project-oversize');
      assert.match(await getStatus(), /project size limit/i);
      assert.deepEqual(await getWorkspace(), expectedLegacyWorkspace());
      return;
    }

    if (scenario === 'legacy-rollback-check') {
      assert.deepEqual(await getWorkspace(), expectedLegacyWorkspace());
      return;
    }

    throw new Error(`Unknown NATIVE_SCENARIO: ${scenario}`);
  });
});
