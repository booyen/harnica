#!/usr/bin/env node
import { execFileSync, spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  detectChangedFiles,
  getGitStatusShort,
  handleHookEnd,
  handleHookPreCompact,
  handleHookStart,
  handleHookStop,
  readStdinJson,
} from './harness-sync.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PACKAGE_ROOT = path.resolve(__dirname, '..');
const BUNDLED_SKILLS_ROOT = path.join(PACKAGE_ROOT, 'skills');
const BUNDLED_SKILL_NAMES = ['harnica', 'handoff', 'checkpoint', 'harnica-status'];
const STATUS_TEMPLATE_PATH = path.join(
  BUNDLED_SKILLS_ROOT,
  'harnica',
  'references',
  'status-template.md',
);
const PACKAGE_JSON = JSON.parse(readFileSync(path.join(PACKAGE_ROOT, 'package.json'), 'utf8'));

const MAX_STATUS_LINES = 80;
const MAX_LOG_ENTRIES = 5;

const AGENTS_BLOCK = [
  '<!-- harnica:start -->',
  '## Cross-Harness Continuity (Harnica)',
  '',
  '- Read `STATUS.md` at session start before asking questions or repeating prior work.',
  '- Before ending any turn that modifies code, plans, or blockers, update `STATUS.md`.',
  '- Keep `STATUS.md` under 80 lines with at most 5 entries in `## Recent Session Log` (newest first).',
  '- Canonical skills live in `.agents/skills/<name>/SKILL.md` (symlinked at `.claude/skills`).',
  '<!-- harnica:end -->',
].join('\n');

function printHelp() {
  console.log(`harnica v${PACKAGE_JSON.version} — Cross-harness continuity for Claude Code & Antigravity

Usage:
  harnica init [--dir <path>] [--cmd <cmd>] [--private] [--cursor]
                                                      Scaffold Harnica in a local project
  harnica init --repo <owner/name> [--branch <name>]  Open a PR adding Harnica to a GitHub repo
  harnica status [--dir <path>]                       Show STATUS.md, git status, and health checks
  harnica log "<message>" [--harness <name>]          Prepend a rolling session log entry (max 5)
  harnica handoff [--dir <path>] [--no-copy]          Print & copy handoff prompt for web AI chats
  harnica doctor [--dir <path>]                       Verify Node, Git, hooks, symlinks, and STATUS.md
  harnica sync [--dir <path>] [--cmd <cmd>]           Verify and repair cross-harness wiring
  harnica hook <start|stop|precompact|end> --harness <claude|antigravity>

Options:
  --dir <path>         Target project root (default: current directory)
  --repo <owner/name>  Initialize a remote GitHub repo via PR (requires gh CLI)
  --branch <name>      Branch name for --repo PR (default: "chore/add-harnica")
  --cmd <command>      Hook command prefix (default: "npx -y harnica")
  --private            Exclude STATUS.md locally via .git/info/exclude (for team repos)
  --cursor             Also write .cursor/rules/harnica.mdc (auto-enabled if .cursor/ exists)
  --force              Allow running init/sync in home or root directory
  --no-copy            Print handoff to stdout without copying to clipboard
  --harness <name>     Harness identifier ("claude" or "antigravity")
  -h, --help           Show this help message
  -v, --version        Show version`);
}

/**
 * Simple zero-dependency argument parser.
 * @param {string[]} argv
 */
function parseArgs(argv) {
  const positionals = [];
  const flags = {};

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '-h' || token === '--help') {
      flags.help = true;
    } else if (token === '-v' || token === '--version') {
      flags.version = true;
    } else if (token.startsWith('--')) {
      const eqIdx = token.indexOf('=');
      if (eqIdx !== -1) {
        flags[token.slice(2, eqIdx)] = token.slice(eqIdx + 1);
      } else {
        const key = token.slice(2);
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('--')) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else {
      positionals.push(token);
    }
  }

  return { positionals, flags };
}

function readJsonFile(filePath) {
  if (!existsSync(filePath)) {
    return {};
  }
  const raw = readFileSync(filePath, 'utf8').trim();
  if (!raw) {
    return {};
  }
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error(`Expected a JSON object in ${filePath}`);
    }
    return parsed;
  } catch (err) {
    throw new Error(
      `Invalid JSON in ${filePath}: ${err instanceof Error ? err.message : String(err)}. Fix the syntax and re-run.`,
    );
  }
}

function assertValidDirectory(dirPath) {
  if (!existsSync(dirPath)) {
    throw new Error(`Directory does not exist: ${dirPath}`);
  }
  const stat = lstatSync(dirPath);
  if (!stat.isDirectory()) {
    throw new Error(`Path is not a directory: ${dirPath}`);
  }
}

function assertSafeProjectRoot(projectRoot, force = false) {
  if (force) return;
  const resolved = path.resolve(projectRoot);
  const home = path.resolve(os.homedir());
  const fsRoot = path.parse(resolved).root;

  if (resolved === home) {
    throw new Error(
      `Refusing to initialize Harnica in your home directory (${home}). ` +
        'cd into a project folder first, or pass --force to override.',
    );
  }
  if (resolved === fsRoot) {
    throw new Error(
      `Refusing to initialize Harnica in the filesystem root (${fsRoot}). ` +
        'cd into a project folder first, or pass --force to override.',
    );
  }
}

function writeJsonFile(filePath, data) {
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

function upsertAgentsBlock(projectRoot) {
  const agentsPath = path.join(projectRoot, 'AGENTS.md');
  const startMarker = '<!-- harnica:start -->';
  const endMarker = '<!-- harnica:end -->';

  if (!existsSync(agentsPath)) {
    writeFileSync(agentsPath, `# Agent Instructions\n\n${AGENTS_BLOCK}\n`, 'utf8');
    return 'created';
  }

  const existing = readFileSync(agentsPath, 'utf8');
  const startIdx = existing.indexOf(startMarker);
  const endIdx = existing.indexOf(endMarker);

  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    const updated =
      existing.slice(0, startIdx) + AGENTS_BLOCK + existing.slice(endIdx + endMarker.length);
    if (updated === existing) {
      return 'unchanged';
    }
    writeFileSync(agentsPath, updated, 'utf8');
    return 'updated';
  }

  const sep = existing.endsWith('\n\n') ? '' : existing.endsWith('\n') ? '\n' : '\n\n';
  writeFileSync(agentsPath, `${existing}${sep}${AGENTS_BLOCK}\n`, 'utf8');
  return 'appended';
}

function ensureClaudeMd(projectRoot) {
  const claudePath = path.join(projectRoot, 'CLAUDE.md');
  if (existsSync(claudePath)) {
    return 'unchanged';
  }
  writeFileSync(claudePath, '@AGENTS.md\n', 'utf8');
  return 'created';
}

function ensureUnifiedSkills(projectRoot) {
  const targetSkillsRoot = path.join(projectRoot, '.agents', 'skills');
  mkdirSync(targetSkillsRoot, { recursive: true });
  for (const name of BUNDLED_SKILL_NAMES) {
    cpSync(path.join(BUNDLED_SKILLS_ROOT, name), path.join(targetSkillsRoot, name), {
      recursive: true,
    });
  }

  const claudeDir = path.join(projectRoot, '.claude');
  mkdirSync(claudeDir, { recursive: true });

  const claudeSkillsPath = path.join(claudeDir, 'skills');
  const desiredTarget = path.join('..', '.agents', 'skills');

  try {
    const stat = lstatSync(claudeSkillsPath);
    if (stat.isSymbolicLink()) {
      const currentTarget = readlinkSync(claudeSkillsPath);
      if (currentTarget === desiredTarget) {
        return { skill: 'synced', symlink: 'unchanged' };
      }
      unlinkSync(claudeSkillsPath);
      symlinkSync(desiredTarget, claudeSkillsPath, 'dir');
      return { skill: 'synced', symlink: 'relinked' };
    }
    return {
      skill: 'synced',
      symlink: 'skipped (.claude/skills already exists as a non-symlink)',
    };
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      symlinkSync(desiredTarget, claudeSkillsPath, 'dir');
      return { skill: 'synced', symlink: 'created' };
    }
    throw err;
  }
}

function tryGit(projectRoot, args) {
  try {
    return execFileSync('git', args, {
      cwd: projectRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
}

function buildSmartStatusMd(projectRoot) {
  const branch = tryGit(projectRoot, ['rev-parse', '--abbrev-ref', 'HEAD']);
  const lastCommit = tryGit(projectRoot, ['log', '-1', '--pretty=%s']);
  const changed = detectChangedFiles(projectRoot);

  if (!branch && !lastCommit && changed.length === 0) {
    return readFileSync(STATUS_TEMPLATE_PATH, 'utf8');
  }

  const branchLabel = branch || 'current branch';
  const taskLine = lastCommit
    ? `Continue work on \`${branchLabel}\` (latest commit: ${lastCommit})`
    : `Continue work on \`${branchLabel}\``;

  const stateParts = [`Branch \`${branchLabel}\``];
  if (changed.length > 0) {
    const preview = changed.slice(0, 5).join(', ');
    const extra = changed.length > 5 ? ` (+${changed.length - 5} more)` : '';
    stateParts.push(`uncommitted changes: ${preview}${extra}`);
  } else {
    stateParts.push('working tree clean');
  }

  return [
    '# Project Status & Handoff',
    '',
    '> Read at session start. Update before ending any turn that modifies code, plans, or blockers.',
    '> Keep under 80 lines (last 5 log entries only).',
    '',
    '## Now',
    `- **Task:** ${taskLine}`,
    `- **State:** ${stateParts.join('; ')}`,
    '- **Blockers:** None',
    '',
    '## Next',
    '- [ ] Confirm next concrete step and update `## Now`',
    '',
    '## Working Context',
    '- Shared rules live in `AGENTS.md` (linked via `CLAUDE.md`); skills live in `.agents/skills/`.',
    '',
    '## Recent Session Log (Max 5 — newest first)',
    `- \`${formatLocalTimestamp()} [harnica]\` — Initialized Harnica on \`${branchLabel}\`${lastCommit ? ` (last commit: ${lastCommit})` : ''}.`,
    '',
  ].join('\n');
}

function ensureStatusMd(projectRoot) {
  const statusPath = path.join(projectRoot, 'STATUS.md');
  if (existsSync(statusPath)) {
    return 'unchanged';
  }
  const content = buildSmartStatusMd(projectRoot);
  writeFileSync(statusPath, content, 'utf8');
  return 'created';
}

function ensurePrivateExclude(projectRoot) {
  const gitDir = tryGit(projectRoot, ['rev-parse', '--git-dir']);
  if (!gitDir) {
    return 'skipped (not a git repo)';
  }
  const excludePath = path.resolve(projectRoot, gitDir, 'info', 'exclude');
  mkdirSync(path.dirname(excludePath), { recursive: true });
  const existing = existsSync(excludePath) ? readFileSync(excludePath, 'utf8') : '';
  const lines = existing.split(/\r?\n/).map((l) => l.trim());
  if (lines.includes('STATUS.md')) {
    return 'unchanged';
  }
  const prefix = existing && !existing.endsWith('\n') ? '\n' : '';
  writeFileSync(excludePath, `${existing}${prefix}# Harnica private handoff\nSTATUS.md\n`, 'utf8');
  return 'added STATUS.md';
}

function ensureCursorRule(projectRoot, forceCursor) {
  const cursorDir = path.join(projectRoot, '.cursor');
  if (!forceCursor && !existsSync(cursorDir)) {
    return null;
  }
  const rulePath = path.join(cursorDir, 'rules', 'harnica.mdc');
  mkdirSync(path.dirname(rulePath), { recursive: true });
  const ruleContent = [
    '---',
    'description: Cross-harness continuity with STATUS.md (Harnica)',
    'alwaysApply: true',
    '---',
    '',
    'Read `STATUS.md` and `AGENTS.md` in the project root at the start of a task.',
    'Before finishing any turn that modifies code, plans, or blockers, update `STATUS.md` (keep under 80 lines, max 5 entries in `## Recent Session Log`, newest first).',
    '',
  ].join('\n');
  if (existsSync(rulePath) && readFileSync(rulePath, 'utf8') === ruleContent) {
    return 'unchanged';
  }
  writeFileSync(rulePath, ruleContent, 'utf8');
  return 'configured';
}

function isHarnicaClaudeHookGroup(group, eventSubcommand) {
  if (!group || !Array.isArray(group.hooks)) return false;
  return group.hooks.some(
    (h) =>
      typeof h?.command === 'string' &&
      h.command.includes(`hook ${eventSubcommand}`) &&
      h.command.includes('--harness claude'),
  );
}

function ensureClaudeSettings(projectRoot, hookCmd) {
  const settingsPath = path.join(projectRoot, '.claude', 'settings.json');
  const settings = readJsonFile(settingsPath);
  if (!settings.hooks || typeof settings.hooks !== 'object') {
    settings.hooks = {};
  }

  for (const [eventName, subcommand] of [
    ['SessionStart', 'start'],
    ['Stop', 'stop'],
    ['PreCompact', 'precompact'],
    ['SessionEnd', 'end'],
  ]) {
    const list = Array.isArray(settings.hooks[eventName]) ? settings.hooks[eventName] : [];
    const desiredGroup = {
      hooks: [
        {
          type: 'command',
          command: `${hookCmd} hook ${subcommand} --harness claude`,
        },
      ],
    };

    const existingIdx = list.findIndex((g) => isHarnicaClaudeHookGroup(g, subcommand));
    if (existingIdx !== -1) {
      list[existingIdx] = desiredGroup;
    } else {
      list.push(desiredGroup);
    }
    settings.hooks[eventName] = list;
  }

  writeJsonFile(settingsPath, settings);
  return 'configured';
}

function ensureAntigravityHooks(projectRoot, hookCmd) {
  const hooksPath = path.join(projectRoot, '.agents', 'hooks.json');
  const hooksConfig = readJsonFile(hooksPath);

  hooksConfig.harnica = {
    SessionStart: [
      {
        type: 'command',
        command: `${hookCmd} hook start --harness antigravity`,
      },
    ],
    Stop: [
      {
        type: 'command',
        command: `${hookCmd} hook stop --harness antigravity`,
      },
    ],
  };

  writeJsonFile(hooksPath, hooksConfig);
  return 'configured';
}

function inspectStatusHealth(projectRoot) {
  const statusPath = path.join(projectRoot, 'STATUS.md');
  if (!existsSync(statusPath)) {
    return { exists: false, lines: 0, logEntries: 0, warnings: ['STATUS.md is missing'] };
  }

  const content = readFileSync(statusPath, 'utf8');
  const lines = content.split(/\r?\n/).length;

  let inLogSection = false;
  let logEntries = 0;
  for (const line of content.split(/\r?\n/)) {
    if (/^##\s+Recent Session Log/i.test(line)) {
      inLogSection = true;
      continue;
    }
    if (inLogSection && /^##\s+/.test(line)) {
      break;
    }
    if (inLogSection && /^\s*-\s+/.test(line)) {
      logEntries++;
    }
  }

  const warnings = [];
  if (lines >= MAX_STATUS_LINES) {
    warnings.push(`STATUS.md has ${lines} lines (keep strictly under ${MAX_STATUS_LINES})`);
  }
  if (logEntries > MAX_LOG_ENTRIES) {
    warnings.push(`Recent Session Log has ${logEntries} entries (max ${MAX_LOG_ENTRIES})`);
  }

  return { exists: true, lines, logEntries, warnings };
}

function formatLocalTimestamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function detectDefaultHarness() {
  if (process.env.CLAUDECODE || process.env.CLAUDE_CODE) return 'claude';
  if (process.env.ANTIGRAVITY || process.env.AGY_SESSION_ID) return 'antigravity';
  return 'agent';
}

function cmdInit(
  projectRoot,
  hookCmd,
  { isPrivate = false, withCursor = false, force = false } = {},
) {
  assertValidDirectory(projectRoot);
  assertSafeProjectRoot(projectRoot, force);

  const results = {
    agentsMd: upsertAgentsBlock(projectRoot),
    claudeMd: ensureClaudeMd(projectRoot),
    skills: ensureUnifiedSkills(projectRoot),
    statusMd: ensureStatusMd(projectRoot),
    claudeSettings: ensureClaudeSettings(projectRoot, hookCmd),
    antigravityHooks: ensureAntigravityHooks(projectRoot, hookCmd),
    privateExclude: isPrivate ? ensurePrivateExclude(projectRoot) : null,
    cursorRule: ensureCursorRule(projectRoot, withCursor),
  };

  console.log(`Harnica initialized in ${projectRoot}:`);
  console.log(`  - AGENTS.md: ${results.agentsMd}`);
  console.log(`  - CLAUDE.md: ${results.claudeMd}`);
  console.log(`  - .agents/skills/ (${BUNDLED_SKILL_NAMES.join(', ')}): ${results.skills.skill}`);
  console.log(`  - .claude/skills -> ../.agents/skills: ${results.skills.symlink}`);
  console.log(`  - STATUS.md: ${results.statusMd}`);
  console.log(`  - .claude/settings.json: ${results.claudeSettings}`);
  console.log(`  - .agents/hooks.json: ${results.antigravityHooks}`);
  if (results.privateExclude) {
    console.log(`  - .git/info/exclude (private mode): ${results.privateExclude}`);
  }
  if (results.cursorRule) {
    console.log(`  - .cursor/rules/harnica.mdc: ${results.cursorRule}`);
  }
  if (!tryGit(projectRoot, ['rev-parse', '--git-dir'])) {
    console.log('\nTip: This folder is not a Git repo yet. Run `git init` so Stop hooks can detect changed files.');
  }
  return 0;
}

function copyToClipboard(text) {
  const candidates =
    process.platform === 'darwin'
      ? [['pbcopy', []]]
      : process.platform === 'win32'
        ? [['clip', []]]
        : [
            ['wl-copy', []],
            ['xclip', ['-selection', 'clipboard']],
            ['xsel', ['--clipboard', '--input']],
          ];

  for (const [cmd, args] of candidates) {
    const res = spawnSync(cmd, args, { input: text, encoding: 'utf8' });
    if (!res.error && res.status === 0) {
      return cmd;
    }
  }
  return null;
}

function cmdHandoff(projectRoot, { copy = true } = {}) {
  const statusPath = path.join(projectRoot, 'STATUS.md');
  const sections = ['Continue this task using the current Harnica project handoff below.'];

  if (existsSync(statusPath)) {
    sections.push(readFileSync(statusPath, 'utf8').trim());
  } else {
    sections.push('STATUS.md not found in project root. Run `harnica init` first.');
  }

  const gitStatus = getGitStatusShort(projectRoot);
  if (gitStatus) {
    sections.push('## Git Status\n```text\n' + gitStatus + '\n```');
  }

  const diffStat = tryGit(projectRoot, ['diff', '--stat']);
  if (diffStat) {
    sections.push('## Uncommitted Diff Stat\n```text\n' + diffStat + '\n```');
  }

  const payload = `${sections.join('\n\n')}\n`;
  process.stdout.write(payload);

  if (copy) {
    const tool = copyToClipboard(payload);
    if (tool) {
      console.error(`\nCopied handoff prompt to clipboard (via ${tool}).`);
    } else {
      console.error('\nNote: clipboard utility not available; printed handoff to stdout.');
    }
  }
  return 0;
}

function cmdDoctor(projectRoot) {
  const checks = [];
  const add = (ok, label, detail = '') => checks.push({ ok, label, detail });

  // 1. Node >= 20
  const nodeMajor = Number(process.versions.node.split('.')[0]);
  add(nodeMajor >= 20, `Node.js ${process.versions.node}`, nodeMajor >= 20 ? '' : 'requires >= 20');

  // 2. Git repository
  const inGit = Boolean(tryGit(projectRoot, ['rev-parse', '--git-dir']));
  add(inGit, 'Git repository', inGit ? '' : 'run `git init` for change detection');

  // 3. AGENTS.md block
  const agentsPath = path.join(projectRoot, 'AGENTS.md');
  const agentsText = existsSync(agentsPath) ? readFileSync(agentsPath, 'utf8') : '';
  const hasAgentsBlock =
    agentsText.includes('<!-- harnica:start -->') && agentsText.includes('<!-- harnica:end -->');
  add(hasAgentsBlock, 'AGENTS.md continuity block', hasAgentsBlock ? '' : 'run `harnica sync`');

  // 4. CLAUDE.md
  const claudeOk = existsSync(path.join(projectRoot, 'CLAUDE.md'));
  add(claudeOk, 'CLAUDE.md', claudeOk ? '' : 'missing');

  // 5. Skill
  const skillOk = existsSync(path.join(projectRoot, '.agents', 'skills', 'harnica', 'SKILL.md'));
  add(skillOk, '.agents/skills/harnica/SKILL.md', skillOk ? '' : 'run `harnica sync`');

  // 6. Symlink
  let symlinkOk = false;
  let symlinkDetail = 'run `harnica sync`';
  try {
    const p = path.join(projectRoot, '.claude', 'skills');
    const stat = lstatSync(p);
    if (stat.isSymbolicLink()) {
      symlinkOk = readlinkSync(p) === path.join('..', '.agents', 'skills');
      if (symlinkOk) symlinkDetail = '';
    } else {
      symlinkDetail = 'exists as a real directory (not a symlink to ../.agents/skills)';
    }
  } catch {
    symlinkOk = false;
  }
  add(symlinkOk, '.claude/skills -> ../.agents/skills symlink', symlinkDetail);

  // 7. Claude hooks
  let claudeHooksOk = false;
  try {
    const s = readJsonFile(path.join(projectRoot, '.claude', 'settings.json'));
    claudeHooksOk = Boolean(
      s?.hooks?.SessionStart?.length &&
        s?.hooks?.Stop?.length &&
        s?.hooks?.PreCompact?.length &&
        s?.hooks?.SessionEnd?.length,
    );
  } catch {
    claudeHooksOk = false;
  }
  add(
    claudeHooksOk,
    '.claude/settings.json hooks (SessionStart, Stop, PreCompact, SessionEnd)',
    claudeHooksOk ? '' : 'run `harnica sync`',
  );

  // 8. Antigravity hooks
  let agyHooksOk = false;
  try {
    const h = readJsonFile(path.join(projectRoot, '.agents', 'hooks.json'));
    agyHooksOk = Boolean(h?.harnica?.SessionStart?.length && h?.harnica?.Stop?.length);
  } catch {
    agyHooksOk = false;
  }
  add(agyHooksOk, '.agents/hooks.json hooks (SessionStart, Stop)', agyHooksOk ? '' : 'run `harnica sync`');

  // 9. STATUS.md health
  const health = inspectStatusHealth(projectRoot);
  const statusOk = health.exists && health.warnings.length === 0;
  add(
    statusOk,
    `STATUS.md (${health.lines}/${MAX_STATUS_LINES} lines, ${health.logEntries}/${MAX_LOG_ENTRIES} logs)`,
    health.warnings.join('; '),
  );

  console.log(`Harnica doctor (${projectRoot}):`);
  for (const c of checks) {
    const icon = c.ok ? '✓' : '✗';
    console.log(`  ${icon} ${c.label}${c.detail ? ` — ${c.detail}` : ''}`);
  }

  const failed = checks.filter((c) => !c.ok).length;
  console.log(
    failed === 0 ? '\nAll checks passed.' : `\n${failed} check(s) need attention. Run \`harnica sync\` to repair.`,
  );
  return failed === 0 ? 0 : 1;
}

function cmdStatus(projectRoot) {
  const statusPath = path.join(projectRoot, 'STATUS.md');
  if (existsSync(statusPath)) {
    console.log(readFileSync(statusPath, 'utf8').trimEnd());
  } else {
    console.log('STATUS.md not found. Run `harnica init` to scaffold it.');
  }

  const gitStatus = getGitStatusShort(projectRoot);
  if (gitStatus) {
    console.log('\n--- git status -sb ---');
    console.log(gitStatus);
  }

  const health = inspectStatusHealth(projectRoot);
  console.log(
    `\n--- health ---\nSTATUS.md: ${health.exists ? `${health.lines} lines (limit <${MAX_STATUS_LINES}), ${health.logEntries}/${MAX_LOG_ENTRIES} log entries` : 'missing'}`,
  );
  for (const warning of health.warnings) {
    console.log(`WARNING: ${warning}`);
  }
  return 0;
}

function cmdLog(projectRoot, message, harness) {
  if (!message || !message.trim()) {
    console.error('Error: `harnica log` requires a message. Example: harnica log "Fixed auth tests" --harness claude');
    return 1;
  }

  const statusPath = path.join(projectRoot, 'STATUS.md');
  if (!existsSync(statusPath)) {
    ensureStatusMd(projectRoot);
  }

  const content = readFileSync(statusPath, 'utf8');
  const lines = content.split(/\r?\n/);
  const headingIdx = lines.findIndex((l) => /^##\s+Recent Session Log/i.test(l));
  const entry = `- \`${formatLocalTimestamp()} [${harness}]\` — ${message.trim()}`;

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

  const finalContent = `${updatedLines.join('\n').trimEnd()}\n`;
  writeFileSync(statusPath, finalContent, 'utf8');

  const health = inspectStatusHealth(projectRoot);
  console.log(`Logged to STATUS.md (${health.lines} lines, ${health.logEntries}/${MAX_LOG_ENTRIES} entries):`);
  console.log(`  ${entry}`);
  for (const warning of health.warnings) {
    console.warn(`WARNING: ${warning}`);
  }
  return 0;
}

function cmdSync(projectRoot, hookCmd, opts = {}) {
  cmdInit(projectRoot, hookCmd, opts);
  const health = inspectStatusHealth(projectRoot);
  if (health.warnings.length > 0) {
    console.log('\nHealth warnings:');
    for (const warning of health.warnings) {
      console.log(`  - ${warning}`);
    }
  } else {
    console.log(`\nSTATUS.md health: OK (${health.lines} lines, ${health.logEntries}/${MAX_LOG_ENTRIES} entries)`);
  }
  return 0;
}

function cmdInitRemoteRepo(repoSlug, hookCmd, branchName = 'chore/add-harnica') {
  if (!/^[^/\s]+\/[^/\s]+$/.test(repoSlug)) {
    console.error('Error: `--repo` must be in "owner/name" format (e.g., booyen/my-app).');
    return 1;
  }

  try {
    execFileSync('gh', ['--version'], { stdio: 'ignore' });
  } catch {
    console.error('Error: GitHub CLI (`gh`) is required for `harnica init --repo`. Install it from https://cli.github.com/');
    return 1;
  }

  const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'harnica-remote-'));
  try {
    console.log(`Cloning ${repoSlug} into temporary workspace...`);
    execFileSync('gh', ['repo', 'clone', repoSlug, tmpDir, '--', '--depth', '1'], {
      stdio: 'inherit',
    });

    execFileSync('git', ['checkout', '-b', branchName], { cwd: tmpDir, stdio: 'inherit' });

    cmdInit(tmpDir, hookCmd);

    const status = execFileSync('git', ['status', '--porcelain'], {
      cwd: tmpDir,
      encoding: 'utf8',
    }).trim();

    if (!status) {
      console.log(`Repository ${repoSlug} already has Harnica configured. No PR needed.`);
      return 0;
    }

    execFileSync('git', ['add', '.'], { cwd: tmpDir, stdio: 'inherit' });
    execFileSync('git', ['commit', '-m', 'chore: add Harnica cross-harness continuity'], {
      cwd: tmpDir,
      stdio: 'inherit',
    });
    execFileSync('git', ['push', '-u', 'origin', branchName], { cwd: tmpDir, stdio: 'inherit' });

    const prBody = [
      '## Summary',
      '- Adds [Harnica](https://github.com/booyen/harnica) for seamless cross-harness handoffs between Claude Code, Claude Desktop, and Antigravity.',
      '- Scaffolds `STATUS.md`, `AGENTS.md` continuity block, `CLAUDE.md`, `.agents/skills/harnica`, `.claude/skills` symlink, and dual lifecycle hooks.',
    ].join('\n');

    execFileSync(
      'gh',
      [
        'pr',
        'create',
        '--title',
        'chore: add Harnica cross-harness continuity',
        '--body',
        prBody,
      ],
      { cwd: tmpDir, stdio: 'inherit' },
    );

    return 0;
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function cmdHook(subcommand, harness) {
  if (
    subcommand !== 'start' &&
    subcommand !== 'stop' &&
    subcommand !== 'precompact' &&
    subcommand !== 'end'
  ) {
    console.error('Error: `harnica hook` expects "start", "stop", "precompact", or "end".');
    return 1;
  }
  if (harness !== 'claude' && harness !== 'antigravity') {
    console.error('Error: `--harness` must be "claude" or "antigravity".');
    return 1;
  }

  const input = await readStdinJson();
  if (subcommand === 'start') {
    return handleHookStart({ harness, input });
  }
  if (subcommand === 'precompact') {
    return handleHookPreCompact({ harness, input });
  }
  if (subcommand === 'end') {
    return handleHookEnd({ harness, input });
  }
  return handleHookStop({ harness, input });
}

async function main() {
  const { positionals, flags } = parseArgs(process.argv.slice(2));

  if (flags.version) {
    console.log(PACKAGE_JSON.version);
    return 0;
  }

  if (flags.help || positionals.length === 0) {
    printHelp();
    return 0;
  }

  const command = positionals[0];
  const projectRoot = path.resolve(typeof flags.dir === 'string' ? flags.dir : process.cwd());
  const hookCmd = typeof flags.cmd === 'string' ? flags.cmd : 'npx -y harnica';

  const initOpts = {
    isPrivate: Boolean(flags.private),
    withCursor: Boolean(flags.cursor),
    force: Boolean(flags.force),
  };

  switch (command) {
    case 'init':
      if (typeof flags.repo === 'string') {
        const branch = typeof flags.branch === 'string' ? flags.branch : 'chore/add-harnica';
        return cmdInitRemoteRepo(flags.repo, hookCmd, branch);
      }
      return cmdInit(projectRoot, hookCmd, initOpts);
    case 'status':
      assertValidDirectory(projectRoot);
      return cmdStatus(projectRoot);
    case 'handoff':
      assertValidDirectory(projectRoot);
      return cmdHandoff(projectRoot, { copy: !flags['no-copy'] });
    case 'doctor':
      assertValidDirectory(projectRoot);
      return cmdDoctor(projectRoot);
    case 'log': {
      assertValidDirectory(projectRoot);
      const message = positionals.slice(1).join(' ');
      const harness = typeof flags.harness === 'string' ? flags.harness : detectDefaultHarness();
      return cmdLog(projectRoot, message, harness);
    }
    case 'sync':
      return cmdSync(projectRoot, hookCmd, initOpts);
    case 'hook':
      try {
        return await cmdHook(positionals[1], flags.harness);
      } catch (err) {
        if (flags.harness === 'antigravity') {
          process.stdout.write('{}\n');
        } else {
          console.error(`Harnica hook warning: ${err instanceof Error ? err.message : String(err)}`);
        }
        return 0;
      }
    default:
      console.error(`Unknown command: ${command}\n`);
      printHelp();
      return 1;
  }
}

try {
  const exitCode = await main();
  process.exit(exitCode);
} catch (err) {
  console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
