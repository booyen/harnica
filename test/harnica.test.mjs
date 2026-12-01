import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CLI_PATH = path.resolve(__dirname, '..', 'src', 'cli.mjs');

function runCli(args, { cwd, input } = {}) {
  return spawnSync(process.execPath, [CLI_PATH, ...args], {
    cwd,
    input,
    encoding: 'utf8',
  });
}

function createTempGitRepo() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'harnica-test-'));
  execFileSync('git', ['init', '-q'], { cwd: dir });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: dir });
  execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: dir });
  writeFileSync(path.join(dir, 'index.js'), 'export const x = 1;\n', 'utf8');
  execFileSync('git', ['add', '.'], { cwd: dir });
  execFileSync('git', ['commit', '-q', '-m', 'init'], { cwd: dir });
  return dir;
}

test('harnica init scaffolds all files, symlink, and dual hooks idempotently', (t) => {
  const dir = createTempGitRepo();
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  // Pre-seed custom AGENTS.md, .claude/settings.json, and .agents/hooks.json
  writeFileSync(path.join(dir, 'AGENTS.md'), '# My Project\n\nCustom rule.\n', 'utf8');

  const res1 = runCli(['init', '--dir', dir]);
  assert.equal(res1.status, 0, res1.stderr);

  // Verify AGENTS.md preserved custom content and appended harnica block
  const agents = readFileSync(path.join(dir, 'AGENTS.md'), 'utf8');
  assert.match(agents, /Custom rule\./);
  assert.match(agents, /<!-- harnica:start -->/);
  assert.match(agents, /<!-- harnica:end -->/);

  // Verify CLAUDE.md
  assert.equal(readFileSync(path.join(dir, 'CLAUDE.md'), 'utf8').trim(), '@AGENTS.md');

  // Verify unified skills (including slash commands) and symlink
  for (const skillName of ['harnica', 'handoff', 'checkpoint', 'harnica-status']) {
    assert.ok(existsSync(path.join(dir, '.agents', 'skills', skillName, 'SKILL.md')));
  }
  assert.ok(
    existsSync(path.join(dir, '.agents', 'skills', 'harnica', 'references', 'status-template.md')),
  );
  const symlinkPath = path.join(dir, '.claude', 'skills');
  assert.ok(lstatSync(symlinkPath).isSymbolicLink());
  assert.equal(readlinkSync(symlinkPath), path.join('..', '.agents', 'skills'));

  // Verify STATUS.md
  assert.ok(existsSync(path.join(dir, 'STATUS.md')));

  // Verify Claude settings.json
  const claudeSettings = JSON.parse(
    readFileSync(path.join(dir, '.claude', 'settings.json'), 'utf8'),
  );
  assert.equal(
    claudeSettings.hooks.SessionStart[0].hooks[0].command,
    'npx -y harnica hook start --harness claude',
  );
  assert.equal(
    claudeSettings.hooks.Stop[0].hooks[0].command,
    'npx -y harnica hook stop --harness claude',
  );
  assert.equal(
    claudeSettings.hooks.PreCompact[0].hooks[0].command,
    'npx -y harnica hook precompact --harness claude',
  );
  assert.equal(
    claudeSettings.hooks.SessionEnd[0].hooks[0].command,
    'npx -y harnica hook end --harness claude',
  );

  // Verify Antigravity hooks.json
  const agyHooks = JSON.parse(readFileSync(path.join(dir, '.agents', 'hooks.json'), 'utf8'));
  assert.equal(
    agyHooks.harnica.SessionStart[0].command,
    'npx -y harnica hook start --harness antigravity',
  );
  assert.equal(
    agyHooks.harnica.Stop[0].command,
    'npx -y harnica hook stop --harness antigravity',
  );

  // Add custom sibling hook and re-run init to verify idempotency + non-destructive merge
  agyHooks['custom-linter'] = { PreInvocation: [{ type: 'command', command: './lint.sh' }] };
  writeFileSync(path.join(dir, '.agents', 'hooks.json'), JSON.stringify(agyHooks, null, 2));

  const res2 = runCli(['init', '--dir', dir]);
  assert.equal(res2.status, 0, res2.stderr);

  const claudeSettings2 = JSON.parse(
    readFileSync(path.join(dir, '.claude', 'settings.json'), 'utf8'),
  );
  assert.equal(claudeSettings2.hooks.SessionStart.length, 1);
  assert.equal(claudeSettings2.hooks.Stop.length, 1);

  const agyHooks2 = JSON.parse(readFileSync(path.join(dir, '.agents', 'hooks.json'), 'utf8'));
  assert.ok(agyHooks2['custom-linter']);
  assert.ok(agyHooks2.harnica);
});

test('harnica log prepends entries and enforces rolling 5-entry cap', (t) => {
  const dir = createTempGitRepo();
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  runCli(['init', '--dir', dir]);

  for (let i = 1; i <= 7; i++) {
    const res = runCli(['log', `Entry number ${i}`, '--harness', 'claude', '--dir', dir]);
    assert.equal(res.status, 0, res.stderr);
  }

  const status = readFileSync(path.join(dir, 'STATUS.md'), 'utf8');
  assert.doesNotMatch(status, /YYYY-MM-DD HH:MM/);
  assert.match(status, /Entry number 7/);
  assert.match(status, /Entry number 3/);
  assert.doesNotMatch(status, /Entry number 2/);
  assert.doesNotMatch(status, /Entry number 1/);

  // Newest first
  assert.ok(status.indexOf('Entry number 7') < status.indexOf('Entry number 6'));
});

test('round-trip handoff: Claude edit -> Stop hook enforces STATUS.md -> Antigravity SessionStart injects it', (t) => {
  const dir = createTempGitRepo();
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  runCli(['init', '--dir', dir]);
  execFileSync('git', ['add', '.'], { cwd: dir });
  execFileSync('git', ['commit', '-q', '-m', 'add harnica'], { cwd: dir });

  // Make STATUS.md stale (10 minutes ago)
  const tenMinAgo = new Date(Date.now() - 10 * 60 * 1000);
  utimesSync(path.join(dir, 'STATUS.md'), tenMinAgo, tenMinAgo);

  // Edit code file without updating STATUS.md
  writeFileSync(path.join(dir, 'index.js'), 'export const x = 42;\n', 'utf8');

  // 1. Claude Stop hook blocks with exit code 2 and stderr reminder
  const claudeStopBlocked = runCli(['hook', 'stop', '--harness', 'claude'], {
    cwd: dir,
    input: JSON.stringify({ cwd: dir, stop_hook_active: false }),
  });
  assert.equal(claudeStopBlocked.status, 2);
  assert.match(claudeStopBlocked.stderr, /index\.js/);
  assert.match(claudeStopBlocked.stderr, /STATUS\.md/);

  // 2. Claude Stop hook allows exit when stop_hook_active is true
  const claudeStopGuard = runCli(['hook', 'stop', '--harness', 'claude'], {
    cwd: dir,
    input: JSON.stringify({ cwd: dir, stop_hook_active: true }),
  });
  assert.equal(claudeStopGuard.status, 0);

  // 3. Antigravity Stop hook (run from .agents/ CWD!) requests continuation
  const agentsDir = path.join(dir, '.agents');
  const agyStopBlocked = runCli(['hook', 'stop', '--harness', 'antigravity'], {
    cwd: agentsDir,
    input: JSON.stringify({ cwd: dir, continuationActive: false, terminationReason: 'NO_TOOL_CALL' }),
  });
  assert.equal(agyStopBlocked.status, 0);
  const agyStopJson = JSON.parse(agyStopBlocked.stdout);
  assert.equal(agyStopJson.decision, 'continue');
  assert.match(agyStopJson.reason, /index\.js/);

  // 4. Antigravity Stop hook allows stop on continuationActive or USER_CANCELED
  const agyStopCont = runCli(['hook', 'stop', '--harness', 'antigravity'], {
    cwd: agentsDir,
    input: JSON.stringify({ cwd: dir, continuationActive: true }),
  });
  assert.deepEqual(JSON.parse(agyStopCont.stdout), {});

  const agyStopCanceled = runCli(['hook', 'stop', '--harness', 'antigravity'], {
    cwd: agentsDir,
    input: JSON.stringify({ cwd: dir, continuationActive: false, terminationReason: 'USER_CANCELED' }),
  });
  assert.deepEqual(JSON.parse(agyStopCanceled.stdout), {});

  // 5. Claude updates STATUS.md via harnica log
  const logRes = runCli(
    ['log', 'Updated x to 42 in index.js; verified locally', '--harness', 'claude', '--dir', dir],
  );
  assert.equal(logRes.status, 0);

  // 6. Both Stop hooks now allow stopping
  const claudeStopOk = runCli(['hook', 'stop', '--harness', 'claude'], {
    cwd: dir,
    input: JSON.stringify({ cwd: dir, stop_hook_active: false }),
  });
  assert.equal(claudeStopOk.status, 0);

  const agyStopOk = runCli(['hook', 'stop', '--harness', 'antigravity'], {
    cwd: agentsDir,
    input: JSON.stringify({ cwd: dir, continuationActive: false }),
  });
  assert.deepEqual(JSON.parse(agyStopOk.stdout), {});

  // 7. Open Antigravity -> SessionStart injects Claude's exact handoff + git status
  const agyStart = runCli(['hook', 'start', '--harness', 'antigravity'], {
    cwd: agentsDir,
    input: JSON.stringify({ cwd: dir, workspacePaths: [dir] }),
  });
  assert.equal(agyStart.status, 0);
  const agyStartJson = JSON.parse(agyStart.stdout);
  const injected = agyStartJson.injectSteps[0].systemMessage.systemMessage;
  assert.match(injected, /Updated x to 42 in index\.js; verified locally/);
  assert.match(injected, /M index\.js/);

  // 8. Claude SessionStart prints plain text handoff + git status
  const claudeStart = runCli(['hook', 'start', '--harness', 'claude'], {
    cwd: dir,
    input: JSON.stringify({ cwd: dir }),
  });
  assert.equal(claudeStart.status, 0);
  assert.match(claudeStart.stdout, /Updated x to 42 in index\.js; verified locally/);
  assert.match(claudeStart.stdout, /M index\.js/);
});

test('auto-snapshot saves uncommitted changes on Claude PreCompact and Antigravity token limit', (t) => {
  const dir = createTempGitRepo();
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  runCli(['init', '--dir', dir]);
  execFileSync('git', ['add', '.'], { cwd: dir });
  execFileSync('git', ['commit', '-q', '-m', 'add harnica'], { cwd: dir });

  const tenMinAgo = new Date(Date.now() - 10 * 60 * 1000);
  utimesSync(path.join(dir, 'STATUS.md'), tenMinAgo, tenMinAgo);
  writeFileSync(path.join(dir, 'index.js'), 'export const x = 99;\n', 'utf8');

  // 1. Claude PreCompact writes [auto-snapshot: pre-compact]
  const preCompact = runCli(['hook', 'precompact', '--harness', 'claude'], {
    cwd: dir,
    input: JSON.stringify({ cwd: dir }),
  });
  assert.equal(preCompact.status, 0);
  const statusAfterCompact = readFileSync(path.join(dir, 'STATUS.md'), 'utf8');
  assert.match(statusAfterCompact, /\[auto-snapshot: pre-compact\]/);
  assert.match(statusAfterCompact, /index\.js/);

  // Make stale again and test Antigravity MAX_TOKEN_BUDGET_EXCEEDED
  utimesSync(path.join(dir, 'STATUS.md'), tenMinAgo, tenMinAgo);
  const agyLimit = runCli(['hook', 'stop', '--harness', 'antigravity'], {
    cwd: path.join(dir, '.agents'),
    input: JSON.stringify({
      cwd: dir,
      continuationActive: false,
      terminationReason: 'MAX_TOKEN_BUDGET_EXCEEDED',
    }),
  });
  assert.equal(agyLimit.status, 0);
  assert.deepEqual(JSON.parse(agyLimit.stdout), {});
  const statusAfterLimit = readFileSync(path.join(dir, 'STATUS.md'), 'utf8');
  assert.match(statusAfterLimit, /\[auto-snapshot: max-token-budget-exceeded\]/);

  // 3. Antigravity ERROR (e.g. quota/429 abort) writes [auto-snapshot: error]
  utimesSync(path.join(dir, 'STATUS.md'), tenMinAgo, tenMinAgo);
  const agyError = runCli(['hook', 'stop', '--harness', 'antigravity'], {
    cwd: path.join(dir, '.agents'),
    input: JSON.stringify({
      cwd: dir,
      continuationActive: false,
      terminationReason: 'ERROR',
      error: '429 rate limit exceeded',
    }),
  });
  assert.equal(agyError.status, 0);
  assert.deepEqual(JSON.parse(agyError.stdout), {});
  const statusAfterError = readFileSync(path.join(dir, 'STATUS.md'), 'utf8');
  assert.match(statusAfterError, /\[auto-snapshot: error\]/);

  // 4. Claude SessionEnd writes [auto-snapshot: session-end]
  utimesSync(path.join(dir, 'STATUS.md'), tenMinAgo, tenMinAgo);
  const claudeEnd = runCli(['hook', 'end', '--harness', 'claude'], {
    cwd: dir,
    input: JSON.stringify({ cwd: dir, reason: 'prompt_input_exit' }),
  });
  assert.equal(claudeEnd.status, 0);
  const statusAfterEnd = readFileSync(path.join(dir, 'STATUS.md'), 'utf8');
  assert.match(statusAfterEnd, /\[auto-snapshot: session-end:prompt_input_exit\]/);

  // 5. Invalid --repo format fails cleanly
  const badRepo = runCli(['init', '--repo', 'not-a-valid-slug']);
  assert.equal(badRepo.status, 1);
  assert.match(badRepo.stderr, /owner\/name/);
});

test('smart STATUS.md pre-fill, --private, --cursor, doctor, and handoff', (t) => {
  const dir = createTempGitRepo();
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  // Modify a file before init to verify smart pre-fill picks up branch, commit, and uncommitted files
  writeFileSync(path.join(dir, 'index.js'), 'export const x = 7;\n', 'utf8');

  const initRes = runCli(['init', '--dir', dir, '--private', '--cursor']);
  assert.equal(initRes.status, 0, initRes.stderr);

  // 1. Smart STATUS.md pre-fill
  const status = readFileSync(path.join(dir, 'STATUS.md'), 'utf8');
  assert.match(status, /latest commit: init/);
  assert.match(status, /uncommitted changes: index\.js/);

  // 2. --private excludes STATUS.md in .git/info/exclude
  const exclude = readFileSync(path.join(dir, '.git', 'info', 'exclude'), 'utf8');
  assert.match(exclude, /^STATUS\.md$/m);

  // 3. --cursor creates .cursor/rules/harnica.mdc
  const cursorRulePath = path.join(dir, '.cursor', 'rules', 'harnica.mdc');
  assert.ok(existsSync(cursorRulePath));
  assert.match(readFileSync(cursorRulePath, 'utf8'), /alwaysApply: true/);

  // 4. harnica doctor passes on healthy repo
  const docOk = runCli(['doctor', '--dir', dir]);
  assert.equal(docOk.status, 0, docOk.stdout);
  assert.match(docOk.stdout, /All checks passed\./);

  // 5. harnica handoff --no-copy includes STATUS.md, git status, and diff stat
  const handoff = runCli(['handoff', '--dir', dir, '--no-copy']);
  assert.equal(handoff.status, 0, handoff.stderr);
  assert.match(handoff.stdout, /Continue this task using the current Harnica project handoff/);
  assert.match(handoff.stdout, /## Git Status/);
  assert.match(handoff.stdout, /## Uncommitted Diff Stat/);
  assert.match(handoff.stdout, /index\.js/);

  // 6. harnica doctor fails cleanly when CLAUDE.md is missing
  rmSync(path.join(dir, 'CLAUDE.md'));
  const docFail = runCli(['doctor', '--dir', dir]);
  assert.equal(docFail.status, 1);
  assert.match(docFail.stdout, /✗ CLAUDE\.md/);
});

test('safety guards and friendly error handling ($HOME, missing dir, bad JSON, non-git)', (t) => {
  // 1. Refuse $HOME without --force
  const homeRes = runCli(['init', '--dir', os.homedir()]);
  assert.equal(homeRes.status, 1);
  assert.match(homeRes.stderr, /Refusing to initialize Harnica in your home directory/);
  assert.doesNotMatch(homeRes.stderr, /at main/);

  // 2. Missing directory fails cleanly
  const missingRes = runCli(['doctor', '--dir', path.join(os.tmpdir(), 'harnica-does-not-exist-xyz')]);
  assert.equal(missingRes.status, 1);
  assert.match(missingRes.stderr, /Directory does not exist/);

  // 3. Non-git folder prints git init tip and handles malformed JSON gracefully
  const nonGitDir = mkdtempSync(path.join(os.tmpdir(), 'harnica-nongit-'));
  t.after(() => rmSync(nonGitDir, { recursive: true, force: true }));

  const nonGitRes = runCli(['init', '--dir', nonGitDir]);
  assert.equal(nonGitRes.status, 0, nonGitRes.stderr);
  assert.match(nonGitRes.stdout, /not a Git repo yet/);

  // Corrupt .claude/settings.json and verify friendly error (no stack trace)
  writeFileSync(path.join(nonGitDir, '.claude', 'settings.json'), '{ bad json', 'utf8');
  const badJsonRes = runCli(['sync', '--dir', nonGitDir]);
  assert.equal(badJsonRes.status, 1);
  assert.match(badJsonRes.stderr, /Invalid JSON in/);
  assert.doesNotMatch(badJsonRes.stderr, /SyntaxError:/);
});
