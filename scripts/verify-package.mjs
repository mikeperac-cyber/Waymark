/**
 * Verify the packaged installer, not just the unpacked folder.
 *
 * Installs release/Waymark-Setup-x64.exe silently into a throwaway directory,
 * checks the installed app.asar is byte-identical to the build output, then runs
 * the packaged smoke suite against the installed executable. That is the only
 * flow that catches a bad asar path, a missing preload file or an installer that
 * quietly kept an older build.
 *
 * Usage: bun scripts/verify-package.mjs [installDir]
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const setup = path.join(rootDir, "release", "Waymark-Setup-x64.exe");
const referenceAsar = path.join(rootDir, "release", "win-unpacked", "resources", "app.asar");
const installDir =
  process.argv[2] || path.join(os.tmpdir(), `waymark-install-${process.pid}`);
const installedExe = path.join(installDir, "Waymark.exe");
const installedAsar = path.join(installDir, "resources", "app.asar");

function fail(message) {
  console.error(`FAIL ${message}`);
  process.exit(1);
}

function sha256(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

if (process.platform !== "win32") fail("the installer check only runs on Windows");
if (!fs.existsSync(setup)) fail("release/Waymark-Setup-x64.exe is missing — run bun run desktop:package first");
if (!fs.existsSync(referenceAsar)) fail("release/win-unpacked/resources/app.asar is missing");

fs.rmSync(installDir, { recursive: true, force: true });
fs.mkdirSync(installDir, { recursive: true });

console.log(`Installing into ${installDir}`);
// NSIS: /S is silent, and /D must be the last argument and unquoted.
const install = spawnSync(setup, ["/S", `/D=${installDir}`], { stdio: "inherit" });
if (install.status !== 0) fail(`installer exited with ${install.status}`);

if (!fs.existsSync(installedExe)) fail("the installer produced no Waymark.exe");
if (!fs.existsSync(installedAsar)) fail("the installer produced no resources/app.asar");

const installedHash = sha256(installedAsar);
const builtHash = sha256(referenceAsar);
if (installedHash !== builtHash) {
  fail(`installed app.asar (${installedHash.slice(0, 12)}) does not match the build (${builtHash.slice(0, 12)})`);
}
console.log(`OK   installed app.asar matches the build (${installedHash.slice(0, 12)})`);

const smoke = spawnSync(process.execPath, [path.join(rootDir, "scripts", "smoke.mjs"), installedExe], {
  stdio: "inherit",
  cwd: rootDir,
});
if (smoke.status !== 0) fail("the packaged smoke suite failed against the installed app");

console.log("Done — the installer, the installed files and the packaged app all check out.");
