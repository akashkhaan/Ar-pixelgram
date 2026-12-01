#!/usr/bin/env node
/**
 * Har successful APK build ke baad naya APK + version.json public
 * "pixelgram-updates" repo me daalta hai. App wahin se update check karta hai,
 * isliye main repo private ho ya public, update aata rahega.
 *
 * Rules:
 *  - version = 100 + APP_BUILD (version.json se, build.gradle jaisa; fallback GITHUB_RUN_NUMBER).
 *  - Fail hua build fix/rerun karke pass ho to bhi publish hota hai,
 *    bas agar usse naya version pehle se live ho to skip.
 *  - Updates repo har baar ek hi commit (orphan, force push) rakhta hai,
 *    taaki purane APK jama hoke repo bhaari na ho.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const UPDATES_REPO = 'akashkhaan/pixelgram-updates';
export const RAW_BASE = `https://raw.githubusercontent.com/${UPDATES_REPO}/main/`;
export const VERSION_CODE_OFFSET = 100;
export const MAX_HISTORY = 40;

export function versionForBuild(buildNumber) {
  const n = Number(buildNumber);
  if (!Number.isInteger(n) || n <= 0) throw new Error(`Invalid build number: ${buildNumber}`);
  return { versionCode: VERSION_CODE_OFFSET + n, versionName: `1.4.${n}` };
}

export function versionForRun(runNumber) {
  return versionForBuild(runNumber);
}

/** Live version se naya ho tabhi publish. Same ya purana => skip. */
export function decidePublish(live, versionCode) {
  const liveCode = Number(live?.versionCode) || 0;
  if (versionCode > liveCode) return { publish: true };
  if (versionCode === liveCode) return { publish: false, reason: `version ${versionCode} already live` };
  return { publish: false, reason: `newer version ${liveCode} already live (this build is ${versionCode})` };
}

export function cleanNote(message) {
  return String(message || '')
    .split('\n')[0]
    .replace(/^(feat|fix|chore|refactor|perf|style|docs|build|ci|test)(\([^)]*\))?!?:\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^./, (c) => c.toUpperCase());
}

/** Commit subjects -> saaf "kya naya hai" list. */
export function notesFromMessages(messages, max = 30) {
  const out = [];
  for (const m of messages) {
    if (/^Merge (pull request|branch|remote)/i.test(m) || /^chore\(release\)/i.test(m) || /\[skip apk\]/i.test(m)) continue;
    const n = cleanNote(m);
    if (!n || n.length < 3 || /^(changes|update|updates|wip|bump|initial commit)$/i.test(n) || out.includes(n)) continue;
    out.push(n);
  }
  return out.slice(0, max);
}

/** Naya entry sabse upar; usse purane hi rakho (rerun par duplicate nahi). */
export function buildHistory(previous, entry, max = MAX_HISTORY) {
  const older = (Array.isArray(previous) ? previous : []).filter((e) => Number(e?.versionCode) < entry.versionCode);
  return [entry, ...older].slice(0, max);
}

export function apkFileName(versionCode) {
  return `apk/ar-pixelgram-${versionCode}.apk`;
}

export function buildManifest({ versionCode, versionName, commit, date, notes, apkSize, sha256, previous }) {
  const entry = { versionCode, versionName, commit, date, notes };
  return {
    schema: 1,
    versionCode,
    versionName,
    commit,
    date,
    apkUrl: RAW_BASE + apkFileName(versionCode),
    apkSize,
    sha256,
    notes,
    history: buildHistory(previous?.history, entry),
  };
}

// ---------------------------------------------------------------------------

function git(args, opts = {}) {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts }).trim();
}

function commitNotes(prevCommit) {
  let range = ['-n', '20'];
  if (prevCommit) {
    try {
      git(['cat-file', '-e', `${prevCommit}^{commit}`]);
      range = [`${prevCommit}..HEAD`];
    } catch { /* purana commit history me nahi (force push?) */ }
  }
  const out = git(['log', '--no-merges', '--format=%s', ...range]);
  const notes = notesFromMessages(out ? out.split('\n') : []);
  return notes.length ? notes : ['Bug fixes aur improvements'];
}

function publishOnce({ apkPath, buildNumber, commit, remote, workDir }) {
  const { versionCode, versionName } = versionForBuild(buildNumber);
  rmSync(workDir, { recursive: true, force: true });
  git(['clone', '--depth', '1', '--branch', 'main', remote, workDir]);
  const leaseSha = git(['rev-parse', 'HEAD'], { cwd: workDir });

  const manifestPath = join(workDir, 'version.json');
  const live = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : null;
  const decision = decidePublish(live, versionCode);
  if (!decision.publish) {
    console.log(`Skip publish: ${decision.reason}`);
    return 'skipped';
  }

  const apkBytes = readFileSync(apkPath);
  const sha256 = createHash('sha256').update(apkBytes).digest('hex');
  const manifest = buildManifest({
    versionCode, versionName, commit,
    date: new Date().toISOString(),
    notes: commitNotes(live?.commit),
    apkSize: statSync(apkPath).size,
    sha256,
    previous: live,
  });

  // Sirf naya APK rakho (purane hata do), version.json + history update
  const apkDir = join(workDir, 'apk');
  rmSync(apkDir, { recursive: true, force: true });
  mkdirSync(apkDir, { recursive: true });
  copyFileSync(apkPath, join(workDir, apkFileName(versionCode)));
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  writeFileSync(join(workDir, 'README.md'),
    `# Pixelgram updates\n\nApp yahin se naya version check karta hai. Ye repo apne aap update hota hai, haath se mat chhedna.\n\nLatest: **${versionName}** (${versionCode})\n`);

  git(['checkout', '--orphan', 'publish'], { cwd: workDir });
  git(['add', '-A'], { cwd: workDir });
  git(['commit', '-m', `Pixelgram ${versionName} (${versionCode})`], { cwd: workDir });
  git(['push', `--force-with-lease=main:${leaseSha}`, 'origin', 'publish:main'], { cwd: workDir, stdio: ['ignore', 'inherit', 'inherit'] });
  console.log(`Published ${versionName} (${versionCode}) with ${manifest.notes.length} notes; files: ${readdirSync(apkDir).join(', ')}`);
  return 'published';
}

function main() {
  const apkPath = process.env.APK_PATH || 'out/ar-pixelgram.apk';
  const buildNumber = process.env.APP_BUILD || process.env.GITHUB_RUN_NUMBER;
  const commit = process.env.GITHUB_SHA || git(['rev-parse', 'HEAD']);
  const remote = process.env.UPDATES_REMOTE || `git@github.com:${UPDATES_REPO}.git`;
  const workDir = process.env.UPDATES_WORKDIR || '/tmp/pixelgram-updates';
  if (!existsSync(apkPath)) throw new Error(`APK not found: ${apkPath}`);

  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      publishOnce({ apkPath, buildNumber, commit, remote, workDir });
      return;
    } catch (e) {
      console.warn(`Publish attempt ${attempt} failed: ${e?.stderr || e?.message || e}`);
      if (attempt === 4) throw e;
      execFileSync('sleep', [String(attempt * 5)]);
    }
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
