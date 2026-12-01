import {
  MAX_FILE_BYTES,
  MAX_METADATA_BYTES,
  MAX_PROJECT_BYTES,
  MAX_PROJECT_ENTRIES,
  MAX_PROJECT_FILES,
  byteLength,
  normalizeProjectPath,
} from '../src/lib/project/format';
import {
  WORKSPACE_SCHEMA_VERSION,
  normalizeWorkspace,
  type PersistedWorkspace,
} from '../src/lib/persistence/migrateWorkspace';

const WORKSPACE_KEY = 'docin.native-migration.workspace';
const STAGED_SNAPSHOT_KEY = 'docin.native-migration.staged-snapshot';
const RECEIPT_KEY = 'docin.native-migration.receipt';
const SNAPSHOT_SCHEMA_VERSION = 1;
const MAX_SNAPSHOT_BYTES = MAX_PROJECT_BYTES + MAX_METADATA_BYTES;

const legacyWorkspace = {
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
  projectName: 'Synthetic legacy workspace',
  compositionPaths: ['docs/guide.md'],
  editorMode: 'split',
  theme: 'light',
  fontSize: 18,
  showLineNumbers: true,
  wordWrap: false,
  autoSave: true,
  lastSaved: 1_798_765_432_100,
  dirtyPaths: ['docs/unsaved.md'],
  pendingDeletions: ['docs/removed.md'],
  savedAtByPath: {
    'docs/guide.md': 1_798_765_430_000,
  },
};

const existingTargetWorkspace = {
  files: [
    {
      path: 'docs/new-id-only.md',
      name: 'new-id-only.md',
      content: '# Existing proposed-ID data\n\nThis must not be overwritten.',
    },
  ],
  selectedPath: 'docs/new-id-only.md',
  projectName: 'Existing proposed-ID workspace',
  compositionPaths: ['docs/new-id-only.md'],
  editorMode: 'edit',
  theme: 'dark',
  fontSize: 15,
  showLineNumbers: false,
  wordWrap: true,
  autoSave: false,
  dirtyPaths: [],
  pendingDeletions: [],
};

const statusElement = document.querySelector<HTMLElement>('#status')!;
const workspaceElement = document.querySelector<HTMLElement>('#workspace')!;
const snapshotInput = document.querySelector<HTMLTextAreaElement>('#snapshot')!;

function readWorkspace(): PersistedWorkspace | null {
  const stored = localStorage.getItem(WORKSPACE_KEY);
  return stored ? (JSON.parse(stored) as PersistedWorkspace) : null;
}

function renderWorkspace(): void {
  workspaceElement.textContent = JSON.stringify(readWorkspace(), null, 2);
}

function setStatus(message: string): void {
  statusElement.textContent = message;
  document.body.dataset.result = message;
  renderWorkspace();
}

function persistWorkspace(value: unknown): PersistedWorkspace {
  const workspace = normalizeWorkspace(value) as PersistedWorkspace;
  localStorage.setItem(WORKSPACE_KEY, JSON.stringify(workspace));
  renderWorkspace();
  return workspace;
}

function buildSnapshot(workspace: PersistedWorkspace): string {
  return JSON.stringify({
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    sourceIdentifier: 'com.docin.app',
    sourceAppVersion: '0.1.1',
    workspaceSchemaVersion: WORKSPACE_SCHEMA_VERSION,
    createdAt: '2026-01-02T03:04:05.000Z',
    workspace,
  });
}

function validateSnapshot(serialized: string): { workspace?: PersistedWorkspace; error?: string } {
  if (byteLength(serialized) > MAX_SNAPSHOT_BYTES) {
    return { error: 'Snapshot exceeds the bounded handoff size.' };
  }

  let value: unknown;
  try {
    value = JSON.parse(serialized);
  } catch {
    return { error: 'Snapshot is malformed JSON.' };
  }
  if (!isRecord(value)) return { error: 'Snapshot must be a JSON object.' };
  if (value.schemaVersion !== SNAPSHOT_SCHEMA_VERSION) {
    return {
      error:
        typeof value.schemaVersion === 'number' && value.schemaVersion < SNAPSHOT_SCHEMA_VERSION
          ? 'Snapshot version is older than this fixture supports.'
          : 'Snapshot version is not supported.',
    };
  }
  if (
    value.sourceIdentifier !== 'com.docin.app' ||
    value.workspaceSchemaVersion !== WORKSPACE_SCHEMA_VERSION ||
    !isRecord(value.workspace)
  ) {
    return { error: 'Snapshot source or workspace version is not supported.' };
  }

  const files = value.workspace.files;
  if (!Array.isArray(files) || files.length === 0 || files.length > MAX_PROJECT_FILES) {
    return { error: 'Snapshot document count is outside the supported bounds.' };
  }
  if (files.length + 1 > MAX_PROJECT_ENTRIES) {
    return { error: 'Snapshot entry count is outside the supported bounds.' };
  }

  const paths = new Set<string>();
  let totalFileBytes = 0;
  for (const file of files) {
    if (!isRecord(file) || typeof file.path !== 'string' || typeof file.content !== 'string') {
      return { error: 'Snapshot contains a malformed document.' };
    }
    const path = normalizeProjectPath(file.path);
    if (!path || path !== file.path || paths.has(path)) {
      return { error: 'Snapshot contains an invalid or duplicate document path.' };
    }
    const size = byteLength(file.content);
    if (size > MAX_FILE_BYTES) return { error: `${path} exceeds the per-file size limit.` };
    totalFileBytes += size;
    if (totalFileBytes > MAX_PROJECT_BYTES) {
      return { error: 'Snapshot documents exceed the project size limit.' };
    }
    paths.add(path);
  }

  const workspace = normalizeWorkspace(value.workspace);
  if (!workspace.files || workspace.files.length !== files.length) {
    return { error: 'Snapshot documents could not be normalized safely.' };
  }
  return { workspace: workspace as PersistedWorkspace };
}

async function digest(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function sameWorkspace(left: PersistedWorkspace, right: PersistedWorkspace): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

async function importSnapshot(serialized: string, interruptAt: 'stage' | 'commit' | null = null) {
  const validated = validateSnapshot(serialized);
  if (!validated.workspace) {
    setStatus(`Rejected: ${validated.error}`);
    return;
  }

  const fingerprint = await digest(serialized);
  const workspace = validated.workspace;
  const stagedText = localStorage.getItem(STAGED_SNAPSHOT_KEY);
  const staged = stagedText ? (JSON.parse(stagedText) as { fingerprint: string; serialized: string }) : null;
  const existing = readWorkspace();
  const receiptText = localStorage.getItem(RECEIPT_KEY);
  const receipt = receiptText ? (JSON.parse(receiptText) as { fingerprint: string }) : null;

  if (existing) {
    if (receipt?.fingerprint === fingerprint && sameWorkspace(existing, workspace)) {
      setStatus('Already imported: retry is idempotent.');
      return;
    }
    if (
      !receipt &&
      staged?.fingerprint === fingerprint &&
      sameWorkspace(existing, workspace)
    ) {
      if (interruptAt === 'commit') {
        setStatus('Interrupted after workspace write; staged snapshot is safe to retry.');
        return;
      }
      localStorage.setItem(RECEIPT_KEY, JSON.stringify({ fingerprint }));
      localStorage.removeItem(STAGED_SNAPSHOT_KEY);
      setStatus('Recovered interrupted handoff and recorded its receipt.');
      return;
    }
    setStatus('Rejected: proposed-ID data already exists and was left untouched.');
    return;
  }

  if (staged && staged.fingerprint !== fingerprint) {
    setStatus('Rejected: a different interrupted snapshot is already staged.');
    return;
  }
  if (!staged) {
    localStorage.setItem(
      STAGED_SNAPSHOT_KEY,
      JSON.stringify({ fingerprint, serialized }),
    );
  }
  if (interruptAt === 'stage') {
    setStatus('Interrupted after staging; legacy data remains available for retry.');
    return;
  }

  localStorage.setItem(WORKSPACE_KEY, JSON.stringify(workspace));
  renderWorkspace();
  if (interruptAt === 'commit') {
    setStatus('Interrupted after workspace write; staged snapshot is safe to retry.');
    return;
  }

  localStorage.setItem(RECEIPT_KEY, JSON.stringify({ fingerprint }));
  localStorage.removeItem(STAGED_SNAPSHOT_KEY);
  setStatus('Snapshot imported successfully.');
}

function loadSnapshotFromInput(): string {
  return snapshotInput.value;
}

function setSnapshotInput(value: string): void {
  snapshotInput.value = value;
  snapshotInput.dispatchEvent(new Event('input', { bubbles: true }));
}

async function handleAction(action: string): Promise<void> {
  if (action === 'seed-legacy') {
    clearFixtureData();
    persistWorkspace(legacyWorkspace);
    setStatus('Legacy synthetic workspace seeded.');
  } else if (action === 'seed-target') {
    clearFixtureData();
    persistWorkspace(existingTargetWorkspace);
    setStatus('Existing proposed-ID workspace seeded.');
  } else if (action === 'export') {
    const workspace = readWorkspace();
    if (!workspace) {
      setStatus('No workspace is available to export.');
      return;
    }
    setSnapshotInput(buildSnapshot(workspace));
    setStatus('Versioned app-owned snapshot exported.');
  } else if (action === 'import') {
    await importSnapshot(loadSnapshotFromInput());
  } else if (action === 'interrupt-stage') {
    await importSnapshot(loadSnapshotFromInput(), 'stage');
  } else if (action === 'retry') {
    const staged = localStorage.getItem(STAGED_SNAPSHOT_KEY);
    if (!staged) {
      setStatus('No staged snapshot is available to retry.');
      return;
    }
    await importSnapshot((JSON.parse(staged) as { serialized: string }).serialized);
  } else if (action === 'interrupt-commit') {
    const staged = localStorage.getItem(STAGED_SNAPSHOT_KEY);
    if (!staged) {
      setStatus('No staged snapshot is available to retry.');
      return;
    }
    await importSnapshot((JSON.parse(staged) as { serialized: string }).serialized, 'commit');
  } else if (action === 'clear-fixture') {
    clearFixtureData();
    setStatus('Only fixture-owned synthetic migration keys were cleared.');
  } else if (action === 'bad-malformed') {
    await importSnapshot('{"schemaVersion":');
  } else if (action === 'bad-older') {
    await importSnapshot(JSON.stringify({ schemaVersion: 0 }));
  } else if (action === 'bad-oversized') {
    await importSnapshot('x'.repeat(MAX_SNAPSHOT_BYTES + 1));
  } else if (action === 'bad-file-oversize') {
    await importSnapshot(
      buildSnapshot({
        ...normalizeWorkspace(legacyWorkspace),
        files: [
          {
            path: 'docs/oversized.md',
            name: 'oversized.md',
            content: 'x'.repeat(MAX_FILE_BYTES + 1),
          },
        ],
      } as PersistedWorkspace),
    );
  } else if (action === 'bad-file-count') {
    await importSnapshot(
      buildSnapshot({
        ...normalizeWorkspace(legacyWorkspace),
        files: Array.from({ length: MAX_PROJECT_FILES + 1 }, (_, index) => ({
          path: `docs/document-${index}.md`,
          name: `document-${index}.md`,
          content: 'synthetic',
        })),
      } as PersistedWorkspace),
    );
  } else if (action === 'bad-project-oversize') {
    await importSnapshot(
      buildSnapshot({
        ...normalizeWorkspace(legacyWorkspace),
        files: Array.from({ length: 6 }, (_, index) => ({
          path: `docs/large-${index}.md`,
          name: `large-${index}.md`,
          content: 'x'.repeat(4_300_000),
        })),
      } as PersistedWorkspace),
    );
  }
}

function clearFixtureData(): void {
  localStorage.removeItem(WORKSPACE_KEY);
  localStorage.removeItem(STAGED_SNAPSHOT_KEY);
  localStorage.removeItem(RECEIPT_KEY);
  renderWorkspace();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

document.querySelectorAll<HTMLButtonElement>('button[data-action]').forEach((button) => {
  button.addEventListener('click', () => {
    void handleAction(button.dataset.action ?? '');
  });
});

renderWorkspace();
document.body.dataset.ready = 'true';
setStatus('Fixture ready.');
