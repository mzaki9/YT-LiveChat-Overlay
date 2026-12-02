const fs = require("node:fs");
const path = require("node:path");
const webExt = require("web-ext");

const projectRoot = path.join(__dirname, "..");
const srcDir = path.join(projectRoot, "src");
const manifestPath = path.join(srcDir, "manifest.json");
const defaultArtifactsDir = path.join(projectRoot, "web-ext-artifacts");

function collectManifestAssets(manifest) {
  const assets = new Set();

  if (manifest.icons && typeof manifest.icons === "object") {
    for (const iconPath of Object.values(manifest.icons)) {
      if (typeof iconPath === "string") assets.add(iconPath);
    }
  }

  if (typeof manifest.action?.default_icon === "string") {
    assets.add(manifest.action.default_icon);
  } else if (
    manifest.action?.default_icon &&
    typeof manifest.action.default_icon === "object"
  ) {
    for (const iconPath of Object.values(manifest.action.default_icon)) {
      if (typeof iconPath === "string") assets.add(iconPath);
    }
  }

  for (const cs of manifest.content_scripts || []) {
    for (const jsFile of cs.js || []) assets.add(jsFile);
    for (const cssFile of cs.css || []) assets.add(cssFile);
  }

  for (const bgScript of manifest.background?.scripts || []) {
    assets.add(bgScript);
  }
  if (typeof manifest.background?.service_worker === "string") {
    assets.add(manifest.background.service_worker);
  }

  return Array.from(assets);
}

function validateSourceFiles(assets) {
  if (!fs.existsSync(manifestPath)) {
    throw new Error("Missing src/manifest.json");
  }

  const missing = assets.filter(
    (relPath) => !fs.existsSync(path.join(srcDir, relPath)),
  );
  if (missing.length > 0) {
    throw new Error(`Missing required source files: ${missing.join(", ")}`);
  }
}

function copyFileToDir(relativePath, outputDir) {
  const source = path.join(srcDir, relativePath);
  const destination = path.join(outputDir, relativePath);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.copyFileSync(source, destination);
}

function buildUnpacked(target, baseManifest, assets) {
  const outputDir = path.join(defaultArtifactsDir, `${target}-unpacked`);
  fs.rmSync(outputDir, { recursive: true, force: true });
  fs.mkdirSync(outputDir, { recursive: true });

  for (const asset of assets) {
    copyFileToDir(asset, outputDir);
  }

  const targetManifest = structuredClone(baseManifest);
  if (target === "chrome") {
    targetManifest.background = { service_worker: "js/background.js" };
    delete targetManifest.browser_specific_settings;
  }

  fs.writeFileSync(
    path.join(outputDir, "manifest.json"),
    `${JSON.stringify(targetManifest, null, 2)}\n`,
    "utf8",
  );

  return outputDir;
}

async function buildTarget(target, baseManifest, assets) {
  console.log(`Building for ${target}...`);

  const unpackedDir = buildUnpacked(target, baseManifest, assets);
  const zipFilename = `youtube_live_chat_overlay-${target}-{version}.zip`;
  const expectedZipName = zipFilename.replace(
    "{version}",
    baseManifest.version,
  );
  const expectedZipPath = path.join(defaultArtifactsDir, expectedZipName);

  if (fs.existsSync(expectedZipPath)) {
    fs.unlinkSync(expectedZipPath);
  }

  await webExt.cmd.build(
    {
      sourceDir: unpackedDir,
      artifactsDir: defaultArtifactsDir,
      overwriteDest: true,
      filename: zipFilename,
    },
    { shouldExitProgram: false },
  );

  const label = target === "firefox" ? "Firefox" : "Chrome";
  console.log(`${label} unpacked ready: ${unpackedDir}`);

  if (fs.existsSync(expectedZipPath)) {
    const stats = fs.statSync(expectedZipPath);
    const fileSizeKB = (stats.size / 1024).toFixed(2);
    console.log(`Package: ${expectedZipName} (${fileSizeKB} KB)`);
  }
}

async function run() {
  const targetArg = process.argv[2];
  const validTargets = ["chrome", "firefox"];
  if (targetArg && !validTargets.includes(targetArg)) {
    throw new Error(
      `Unsupported build target "${targetArg}". Use "chrome" or "firefox".`,
    );
  }

  const baseManifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const assets = collectManifestAssets(baseManifest);
  validateSourceFiles(assets);

  fs.mkdirSync(defaultArtifactsDir, { recursive: true });
  const targets = targetArg ? [targetArg] : validTargets;
  for (const target of targets) {
    await buildTarget(target, baseManifest, assets);
  }

  console.log("\nBuild successful!");
}

run().catch((error) => {
  console.error("Build failed:", error.message);
  process.exit(1);
});
