import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execSync } from "node:child_process";
import { createPackage } from "@electron/asar";
import rcedit from "rcedit";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const rootWinDir = path.join(rootDir, "Waymark-win32-x64");
const unpackedWinDir = path.join(rootDir, "release", "win-unpacked");

// Single source of truth for the version: package.json. Bumping it is the only
// step a release needs (the bundled app package and the .exe metadata follow).
const projectPkg = JSON.parse(fs.readFileSync(path.join(rootDir, "package.json"), "utf8"));
const version = projectPkg.version;
const winVersion = `${version.split("-")[0]}.0`;

function resolveWinDir() {
  if (fs.existsSync(path.join(rootWinDir, "Waymark.exe"))) return rootWinDir;
  if (fs.existsSync(path.join(unpackedWinDir, "Waymark.exe"))) return unpackedWinDir;
  return null;
}

const stageDir = path.join(rootDir, "release", ".asar-stage");

async function main() {
  console.log(`Waymark ${version}`);

  console.log("1. Building optimized renderer (dist-electron)...");
  execSync("bun run desktop:build", { cwd: rootDir, stdio: "inherit" });

  console.log("2. Preparing the unpacked app...");
  let winDir = resolveWinDir();
  const expectedElectron = projectPkg.build && projectPkg.build.electronVersion;
  if (winDir && expectedElectron) {
    // Reusing an older release/win-unpacked would ship its Electron runtime (and
    // its Chromium security fixes) instead of the version package.json asks for.
    const stampFile = path.join(winDir, "version");
    const present = fs.existsSync(stampFile) ? fs.readFileSync(stampFile, "utf8").trim() : "";
    if (present && present !== expectedElectron) {
      console.log(`   -> Unpacked Electron ${present} != ${expectedElectron}; rebuilding it`);
      winDir = null;
    }
  }
  if (!winDir) {
    // One command from a clean checkout: produce the unpacked app here instead
    // of failing and asking the operator to run a second command first.
    execSync("bunx electron-builder --win --x64 dir", { cwd: rootDir, stdio: "inherit" });
    winDir = resolveWinDir();
  }
  if (!winDir) {
    console.error("electron-builder did not produce release/win-unpacked/Waymark.exe.");
    process.exit(1);
  }
  const resourcesDir = path.join(winDir, "resources");
  const localesDir = path.join(winDir, "locales");
  const winDirLabel = path.relative(rootDir, winDir).replace(/\\/g, "/");
  console.log(`   -> Using unpacked app at ${winDirLabel}/`);

  console.log("3. Staging application files for ASAR...");
  fs.rmSync(stageDir, { recursive: true, force: true });
  fs.mkdirSync(stageDir, { recursive: true });

  fs.cpSync(path.join(rootDir, "dist-electron"), path.join(stageDir, "dist-electron"), {
    recursive: true,
  });
  fs.cpSync(path.join(rootDir, "electron"), path.join(stageDir, "electron"), {
    recursive: true,
  });

  const appPkg = {
    name: projectPkg.name,
    productName: projectPkg.productName,
    version,
    description: projectPkg.description ?? "Personal offline workspace",
    main: projectPkg.main,
    author: projectPkg.author,
    private: true,
  };
  fs.writeFileSync(
    path.join(stageDir, "package.json"),
    JSON.stringify(appPkg, null, 2),
    "utf8",
  );

  console.log("4. Packing resources/app.asar...");
  const asarPath = path.join(resourcesDir, "app.asar");
  await createPackage(stageDir, asarPath);
  fs.rmSync(stageDir, { recursive: true, force: true });
  const asarSize = fs.statSync(asarPath).size;
  console.log(`   -> Packed app.asar (${(asarSize / 1024).toFixed(1)} KB)`);

  console.log("5. Pruning unused Chromium locale .pak files...");
  if (fs.existsSync(localesDir)) {
    const keepLocales = new Set(["en-US.pak", "en-GB.pak"]);
    let removedCount = 0;
    let removedBytes = 0;
    for (const entry of fs.readdirSync(localesDir)) {
      if (!keepLocales.has(entry)) {
        const fullPath = path.join(localesDir, entry);
        removedBytes += fs.statSync(fullPath).size;
        fs.unlinkSync(fullPath);
        removedCount++;
      }
    }
    console.log(
      `   -> Removed ${removedCount} unused locale files (${(removedBytes / (1024 * 1024)).toFixed(1)} MB saved)`,
    );
  }

  console.log(`6. Embedding icon & Windows metadata (${winVersion}) into Waymark.exe...`);
  const exePath = path.join(winDir, "Waymark.exe");
  const iconPath = path.join(rootDir, "electron", "assets", "icon.ico");
  if (fs.existsSync(exePath) && fs.existsSync(iconPath)) {
    await rcedit(exePath, {
      icon: iconPath,
      "file-version": winVersion,
      "product-version": winVersion,
      "version-string": {
        CompanyName: "Waymark",
        FileDescription: "Waymark — Personal Offline Workspace",
        ProductName: "Waymark",
        InternalName: "Waymark",
        OriginalFilename: "Waymark.exe",
        LegalCopyright: `Copyright © ${new Date().getFullYear()} Waymark`,
      },
    });
    console.log("   -> Embedded icon and version metadata into Waymark.exe");
  }

  console.log("7. Building standalone portable .exe & installer .exe...");
  execSync(
    `bunx electron-builder --win portable nsis --x64 --prepackaged "${winDirLabel}"`,
    { cwd: rootDir, stdio: "inherit" },
  );

  for (const name of ["Waymark-Portable-x64.exe", "Waymark-Setup-x64.exe"]) {
    const builtPath = path.join(rootDir, "release", name);
    if (fs.existsSync(builtPath)) {
      const destRoot = path.join(rootDir, name);
      fs.copyFileSync(builtPath, destRoot);
      const sizeMb = (fs.statSync(destRoot).size / (1024 * 1024)).toFixed(1);
      console.log(`   -> Ready: ${destRoot} (${sizeMb} MB)`);
    }
  }

  console.log("Done!");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
