const fs = require("node:fs");
const path = require("node:path");
const webExt = require("web-ext");

const projectRoot = path.join(__dirname, "..");
const srcDir = path.join(projectRoot, "src");
const manifestPath = path.join(srcDir, "manifest.json");
const packagePath = path.join(projectRoot, "package.json");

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

async function lint() {
  const pkg = JSON.parse(fs.readFileSync(packagePath, "utf8"));
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));

  if (manifest.version !== pkg.version) {
    throw new Error(
      `Manifest version (${manifest.version}) does not match package.json version (${pkg.version})`,
    );
  }

  const assets = collectManifestAssets(manifest);
  const missing = assets.filter(
    (relPath) => !fs.existsSync(path.join(srcDir, relPath)),
  );
  if (missing.length > 0) {
    throw new Error(
      `Missing files referenced in manifest.json: ${missing.join(", ")}`,
    );
  }

  console.log("Linting extension manifest...");
  const result = await webExt.cmd.lint(
    { sourceDir: srcDir },
    { shouldExitProgram: false },
  );
  if (result?.summary?.errors > 0) {
    throw new Error(`web-ext lint reported ${result.summary.errors} error(s)`);
  }
}

lint().catch((err) => {
  console.error("Lint failed:", err);
  process.exit(1);
});
