import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const rootDir = process.cwd();
const distDir = path.join(rootDir, 'dist');

if (!fs.existsSync(distDir)) {
  console.error('dist/ not found. Run `npm run build` first.');
  process.exit(1);
}

const runRoot = (args) => execFileSync('git', args, { cwd: rootDir, stdio: 'inherit' });
const worktreeDir = path.join(os.tmpdir(), `sat-study-ghpages-${Date.now()}`);

try {
  // Clean stale worktree metadata first
  try {
    execFileSync('git', ['worktree', 'prune'], { cwd: rootDir, stdio: 'ignore' });
  } catch {
    // ignore
  }
  try {
    execFileSync('git', ['branch', '-D', 'gh-pages'], { cwd: rootDir, stdio: 'ignore' });
  } catch {
    // ignore
  }

  let hasRemoteGhPages = false;
  try {
    execFileSync('git', ['fetch', 'origin', 'gh-pages:refs/remotes/origin/gh-pages', '--depth=1'], {
      cwd: rootDir,
      stdio: 'inherit',
    });
    hasRemoteGhPages = true;
  } catch {
    hasRemoteGhPages = false;
  }

  if (hasRemoteGhPages) {
    runRoot(['worktree', 'add', '-B', 'gh-pages', worktreeDir, 'origin/gh-pages']);
    for (const entry of fs.readdirSync(worktreeDir)) {
      if (entry === '.git') continue;
      fs.rmSync(path.join(worktreeDir, entry), { recursive: true, force: true });
    }
  } else {
    runRoot(['worktree', 'add', '--orphan', '-b', 'gh-pages', worktreeDir]);
  }

  for (const entry of fs.readdirSync(distDir)) {
    fs.cpSync(path.join(distDir, entry), path.join(worktreeDir, entry), { recursive: true });
  }

  const runWt = (args) => execFileSync('git', args, { cwd: worktreeDir, stdio: 'inherit' });
  runWt(['add', '-A']);

  const status = execFileSync('git', ['status', '--porcelain'], {
    cwd: worktreeDir,
    encoding: 'utf8',
  }).trim();

  if (!status) {
    console.log('No changes to deploy to gh-pages.');
  } else {
    runWt(['commit', '-m', `Deploy Sat Study Studio (${new Date().toISOString().slice(0, 10)})`]);
    runWt(['push', '--progress', 'origin', 'gh-pages']);
    console.log('Successfully deployed dist/ incrementally to gh-pages.');
  }
} finally {
  try {
    execFileSync('git', ['worktree', 'remove', '--force', worktreeDir], {
      cwd: rootDir,
      stdio: 'ignore',
    });
  } catch {
    // ignore
  }
  fs.rmSync(worktreeDir, { recursive: true, force: true });
}
