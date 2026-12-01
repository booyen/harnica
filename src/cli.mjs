#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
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
const BUNDLED_SKILL_DIR = path.join(PACKAGE_ROOT, 'skills', 'harnica');
const STATUS_TEMPLATE_PATH = path.join(BUNDLED_SKILL_DIR, 'references', 'status-template.md');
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
  harnica init [--dir <path>] [--cmd <command>]       Scaffold Harnica in a local project
  harnica init --repo <owner/name> [--branch <name>]  Open a PR adding Harnica to a GitHub repo
  harnica status [--dir <path>]                       Show STATUS.md, git status, and health checks
  harnica log "<message>" [--harness <name>]          Prepend a rolling session log entry (max 5)
  harnica sync [--dir <path>] [--cmd <command>]       Verify and repair cross-harness wiring
  harnica hook <start|stop|precompact|end> --harness <claude|antigravity>

Options:
  --dir <path>         Target project root (default: current directory)
  --repo <owner/name>  Initialize a remote GitHub repo via PR (requires gh CLI)
  --branch <name>      Branch name for --repo PR (default: "chore/add-harnica")
  --cmd <command>      Hook command prefix (default: "npx -y harnica")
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
  return JSON.parse(raw);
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
  const targetSkillDir = path.join(projectRoot, '.agents', 'skills', 'harnica');
  mkdirSync(path.dirname(targetSkillDir), { recursive: true });
  cpSync(BUNDLED_SKILL_DIR, targetSkillDir, { recursive: true });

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

function ensureStatusMd(projectRoot) {
  const statusPath = path.join(projectRoot, 'STATUS.md');
  if (existsSync(statusPath)) {
    return 'unchanged';
  }
  const template = readFileSync(STATUS_TEMPLATE_PATH, 'utf8');
  writeFileSync(statusPath, template, 'utf8');
  return 'created';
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

function cmdInit(projectRoot, hookCmd) {
  const results = {
    agentsMd: upsertAgentsBlock(projectRoot),
    claudeMd: ensureClaudeMd(projectRoot),
    skills: ensureUnifiedSkills(projectRoot),
    statusMd: ensureStatusMd(projectRoot),
    claudeSettings: ensureClaudeSettings(projectRoot, hookCmd),
    antigravityHooks: ensureAntigravityHooks(projectRoot, hookCmd),
  };

  console.log(`Harnica initialized in ${projectRoot}:`);
  console.log(`  - AGENTS.md: ${results.agentsMd}`);
  console.log(`  - CLAUDE.md: ${results.claudeMd}`);
  console.log(`  - .agents/skills/harnica: ${results.skills.skill}`);
  console.log(`  - .claude/skills -> ../.agents/skills: ${results.skills.symlink}`);
  console.log(`  - STATUS.md: ${results.statusMd}`);
  console.log(`  - .claude/settings.json: ${results.claudeSettings}`);
  console.log(`  - .agents/hooks.json: ${results.antigravityHooks}`);
  return 0;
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

function cmdSync(projectRoot, hookCmd) {
  cmdInit(projectRoot, hookCmd);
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

  switch (command) {
    case 'init':
      if (typeof flags.repo === 'string') {
        const branch = typeof flags.branch === 'string' ? flags.branch : 'chore/add-harnica';
        return cmdInitRemoteRepo(flags.repo, hookCmd, branch);
      }
      return cmdInit(projectRoot, hookCmd);
    case 'status':
      return cmdStatus(projectRoot);
    case 'log': {
      const message = positionals.slice(1).join(' ');
      const harness = typeof flags.harness === 'string' ? flags.harness : detectDefaultHarness();
      return cmdLog(projectRoot, message, harness);
    }
    case 'sync':
      return cmdSync(projectRoot, hookCmd);
    case 'hook':
      return cmdHook(positionals[1], flags.harness);
    default:
      console.error(`Unknown command: ${command}\n`);
      printHelp();
      return 1;
  }
}

const exitCode = await main();
process.exit(exitCode);
