import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const STATUS_FRESHNESS_MS = 3 * 60 * 1000;
const MAX_LOG_ENTRIES = 5;

const AUTO_SNAPSHOT_TERMINATION_REASONS = new Set([
  'MAX_INVOCATIONS',
  'MAX_FORCED_INVOCATIONS',
  'MAX_TOKEN_BUDGET_EXCEEDED',
  'ERROR',
]);

const ALLOWED_ANTIGRAVITY_STOP_REASONS = new Set([
  ...AUTO_SNAPSHOT_TERMINATION_REASONS,
  'USER_CANCELED',
  'TERMINAL_STEP_TYPE',
  'TERMINAL_CUSTOM_HOOK',
  'INJECTED_RESPONSE',
]);

/**
 * Reads JSON payload from stdin if available. Returns `{}` on empty/TTY/invalid input.
 * @param {NodeJS.ReadableStream} [stream]
 * @returns {Promise<Record<string, any>>}
 */
export async function readStdinJson(stream = process.stdin) {
  if (stream.isTTY) {
    return {};
  }

  const chunks = [];
  for await (const chunk of stream) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }

  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) {
    return {};
  }

  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Resolves the workspace/project root from hook stdin payload or process.cwd().
 * Antigravity runs hook commands with CWD set to `.agents/`, while passing the
 * workspace root in `input.cwd` / `input.workspacePaths[0]`.
 * @param {Record<string, any>} [input]
 * @param {string} [fallbackCwd]
 * @returns {string}
 */
export function resolveProjectRoot(input = {}, fallbackCwd = process.cwd()) {
  const fromInput =
    (typeof input?.cwd === 'string' && input.cwd.trim()) ||
    (Array.isArray(input?.workspacePaths) &&
      typeof input.workspacePaths[0] === 'string' &&
      input.workspacePaths[0].trim()) ||
    '';

  if (fromInput) {
    return path.resolve(fromInput);
  }

  const resolved = path.resolve(fallbackCwd);
  if (path.basename(resolved) === '.agents') {
    const parent = path.dirname(resolved);
    if (
      existsSync(path.join(parent, '.git')) ||
      existsSync(path.join(parent, 'STATUS.md')) ||
      existsSync(path.join(parent, 'AGENTS.md'))
    ) {
      return parent;
    }
  }

  return resolved;
}

/**
 * Returns `git status -sb` output for the project root, or empty string if not a git repo.
 * @param {string} projectRoot
 * @returns {string}
 */
export function getGitStatusShort(projectRoot) {
  try {
    return execFileSync('git', ['status', '-sb'], {
      cwd: projectRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
}

/**
 * Returns list of modified/added/untracked file paths excluding `STATUS.md`.
 * @param {string} projectRoot
 * @returns {string[]}
 */
export function detectChangedFiles(projectRoot) {
  try {
    const output = execFileSync('git', ['status', '--porcelain'], {
      cwd: projectRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });

    const files = [];
    for (const line of output.split(/\r?\n/)) {
      if (!line || line.length < 4) continue;
      let filePath = line.slice(3).trim();
      // Handle rename lines like "old.js -> new.js"
      const arrowIdx = filePath.indexOf(' -> ');
      if (arrowIdx !== -1) {
        filePath = filePath.slice(arrowIdx + 4).trim();
      }
      // Strip optional surrounding quotes from git porcelain output
      if (filePath.startsWith('"') && filePath.endsWith('"')) {
        filePath = filePath.slice(1, -1);
      }
      if (filePath && filePath !== 'STATUS.md') {
        files.push(filePath);
      }
    }
    return files;
  } catch {
    return [];
  }
}

/**
 * Checks whether `STATUS.md` exists and was modified within `windowMs`.
 * @param {string} projectRoot
 * @param {number} [windowMs]
 * @param {number} [nowMs]
 * @returns {boolean}
 */
export function isStatusRecentlyUpdated(
  projectRoot,
  windowMs = STATUS_FRESHNESS_MS,
  nowMs = Date.now(),
) {
  const statusPath = path.join(projectRoot, 'STATUS.md');
  if (!existsSync(statusPath)) {
    return false;
  }

  try {
    const stat = statSync(statusPath);
    return nowMs - stat.mtimeMs <= windowMs;
  } catch {
    return false;
  }
}

/**
 * Builds the SessionStart handoff context from `STATUS.md` and `git status -sb`.
 * @param {string} projectRoot
 * @returns {string}
 */
export function buildSessionContext(projectRoot) {
  const statusPath = path.join(projectRoot, 'STATUS.md');
  const sections = ['[Harnica Session Handoff]'];

  if (existsSync(statusPath)) {
    const statusContent = readFileSync(statusPath, 'utf8').trim();
    sections.push(statusContent);
  } else {
    sections.push(
      'STATUS.md not found in project root. Run `harnica init` or create STATUS.md before finishing.',
    );
  }

  const gitStatus = getGitStatusShort(projectRoot);
  if (gitStatus) {
    sections.push('## Git Status\n```text\n' + gitStatus + '\n```');
  }

  return sections.join('\n\n');
}

/**
 * Formats the Stop hook reminder message.
 * @param {string[]} changedFiles
 * @returns {string}
 */
function buildStopReminder(changedFiles) {
  const preview = changedFiles.slice(0, 5).join(', ');
  const extra = changedFiles.length > 5 ? ` (+${changedFiles.length - 5} more)` : '';
  return (
    `Code changed without updating STATUS.md in the last 3 minutes (${preview}${extra}). ` +
    'Update STATUS.md (keep under 80 lines, max 5 entries in Recent Session Log) before finishing.'
  );
}

/**
 * Handles the `SessionStart` hook for Claude Code or Antigravity.
 * @param {{ harness: 'claude' | 'antigravity', input?: Record<string, any>, stdout?: NodeJS.WritableStream, fallbackCwd?: string }} options
 * @returns {number} Exit code
 */
export function handleHookStart({
  harness,
  input = {},
  stdout = process.stdout,
  fallbackCwd = process.cwd(),
}) {
  const projectRoot = resolveProjectRoot(input, fallbackCwd);
  const context = buildSessionContext(projectRoot);

  if (harness === 'antigravity') {
    const payload = {
      injectSteps: [
        {
          systemMessage: {
            systemMessage: context,
          },
        },
      ],
    };
    stdout.write(`${JSON.stringify(payload)}\n`);
    return 0;
  }

  if (harness === 'claude') {
    stdout.write(`${context}\n`);
    return 0;
  }

  throw new Error(`Unsupported harness "${harness}". Expected "claude" or "antigravity".`);
}

function formatTimestamp(nowMs = Date.now()) {
  const date = new Date(nowMs);
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * Prepends a compact auto-snapshot entry to `STATUS.md` when a session hits a token/compaction limit.
 * @param {string} projectRoot
 * @param {'claude' | 'antigravity'} harness
 * @param {string} reason
 * @param {string[]} changedFiles
 * @param {number} [nowMs]
 * @returns {boolean} True if snapshot was written
 */
export function appendAutoSnapshot(projectRoot, harness, reason, changedFiles, nowMs = Date.now()) {
  const statusPath = path.join(projectRoot, 'STATUS.md');
  if (!existsSync(statusPath) || changedFiles.length === 0) {
    return false;
  }

  try {
    const content = readFileSync(statusPath, 'utf8');
    const lines = content.split(/\r?\n/);
    const headingIdx = lines.findIndex((l) => /^##\s+Recent Session Log/i.test(l));
    const preview = changedFiles.slice(0, 5).join(', ');
    const extra = changedFiles.length > 5 ? ` (+${changedFiles.length - 5} more)` : '';
    const entry = `- \`${formatTimestamp(nowMs)} [${harness}]\` — [auto-snapshot: ${reason}] Uncommitted changes: ${preview}${extra}`;

    let updatedLines;
    if (headingIdx === -1) {
      updatedLines = [...lines, '', '## Recent Session Log (Max 5 — newest first)', entry];
    } else {
      let sectionEnd = lines.length;
      for (let i = headingIdx + 1; i < lines.length; i++) {
        if (/^##\s+/.test(lines[i])) {
          sectionEnd = i;
          break;
        }
      }

      const existingEntries = lines
        .slice(headingIdx + 1, sectionEnd)
        .map((l) => l.trimEnd())
        .filter((l) => /^\s*-\s+/.test(l))
        .filter((l) => !l.includes('`YYYY-MM-DD HH:MM [antigravity|claude]`'));

      const nextEntries = [entry, ...existingEntries].slice(0, MAX_LOG_ENTRIES);
      const trailing = lines.slice(sectionEnd);
      updatedLines = [
        ...lines.slice(0, headingIdx + 1),
        ...nextEntries,
        ...(trailing.length > 0 ? ['', ...trailing] : []),
      ];
    }

    writeFileSync(statusPath, `${updatedLines.join('\n').trimEnd()}\n`, 'utf8');
    return true;
  } catch {
    return false;
  }
}

/**
 * Handles Claude Code's `PreCompact` hook (fires before context compaction).
 * Automatically snapshots uncommitted files to `STATUS.md` if it has not been updated recently.
 * @param {{ harness: 'claude' | 'antigravity', input?: Record<string, any>, fallbackCwd?: string, nowMs?: number }} options
 * @returns {number} Exit code
 */
export function handleHookPreCompact({
  harness = 'claude',
  input = {},
  fallbackCwd = process.cwd(),
  nowMs = Date.now(),
}) {
  const projectRoot = resolveProjectRoot(input, fallbackCwd);
  const changedFiles = detectChangedFiles(projectRoot);
  if (changedFiles.length > 0 && !isStatusRecentlyUpdated(projectRoot, STATUS_FRESHNESS_MS, nowMs)) {
    appendAutoSnapshot(projectRoot, harness, 'pre-compact', changedFiles, nowMs);
  }
  return 0;
}

/**
 * Handles Claude Code's `SessionEnd` hook (fires when the CLI session exits, e.g. after a usage cap).
 * Automatically snapshots uncommitted files to `STATUS.md` if it has not been updated recently.
 * @param {{ harness?: 'claude' | 'antigravity', input?: Record<string, any>, fallbackCwd?: string, nowMs?: number }} options
 * @returns {number} Exit code
 */
export function handleHookEnd({
  harness = 'claude',
  input = {},
  fallbackCwd = process.cwd(),
  nowMs = Date.now(),
}) {
  const projectRoot = resolveProjectRoot(input, fallbackCwd);
  const changedFiles = detectChangedFiles(projectRoot);
  if (changedFiles.length > 0 && !isStatusRecentlyUpdated(projectRoot, STATUS_FRESHNESS_MS, nowMs)) {
    const reason = typeof input?.reason === 'string' && input.reason.trim()
      ? `session-end:${input.reason.trim().slice(0, 32)}`
      : 'session-end';
    appendAutoSnapshot(projectRoot, harness, reason, changedFiles, nowMs);
  }
  return 0;
}

/**
 * Handles the `Stop` hook for Claude Code or Antigravity.
 * @param {{ harness: 'claude' | 'antigravity', input?: Record<string, any>, stdout?: NodeJS.WritableStream, stderr?: NodeJS.WritableStream, fallbackCwd?: string, nowMs?: number }} options
 * @returns {number} Exit code
 */
export function handleHookStop({
  harness,
  input = {},
  stdout = process.stdout,
  stderr = process.stderr,
  fallbackCwd = process.cwd(),
  nowMs = Date.now(),
}) {
  if (harness !== 'claude' && harness !== 'antigravity') {
    throw new Error(`Unsupported harness "${harness}". Expected "claude" or "antigravity".`);
  }

  // Prevent infinite continuation loops
  if (harness === 'claude' && input?.stop_hook_active === true) {
    return 0;
  }

  const projectRoot = resolveProjectRoot(input, fallbackCwd);

  if (harness === 'antigravity') {
    if (
      typeof input?.terminationReason === 'string' &&
      AUTO_SNAPSHOT_TERMINATION_REASONS.has(input.terminationReason)
    ) {
      const changedFiles = detectChangedFiles(projectRoot);
      if (
        changedFiles.length > 0 &&
        !isStatusRecentlyUpdated(projectRoot, STATUS_FRESHNESS_MS, nowMs)
      ) {
        appendAutoSnapshot(
          projectRoot,
          'antigravity',
          input.terminationReason.toLowerCase().replace(/_/g, '-'),
          changedFiles,
          nowMs,
        );
      }
      stdout.write('{}\n');
      return 0;
    }

    if (
      input?.continuationActive === true ||
      (typeof input?.terminationReason === 'string' &&
        ALLOWED_ANTIGRAVITY_STOP_REASONS.has(input.terminationReason))
    ) {
      stdout.write('{}\n');
      return 0;
    }
  }

  const changedFiles = detectChangedFiles(projectRoot);

  if (changedFiles.length === 0 || isStatusRecentlyUpdated(projectRoot, STATUS_FRESHNESS_MS, nowMs)) {
    if (harness === 'antigravity') {
      stdout.write('{}\n');
    }
    return 0;
  }

  const reminder = buildStopReminder(changedFiles);

  if (harness === 'antigravity') {
    stdout.write(`${JSON.stringify({ decision: 'continue', reason: reminder })}\n`);
    return 0;
  }

  stderr.write(`${reminder}\n`);
  return 2;
}
