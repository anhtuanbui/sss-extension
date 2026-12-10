const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT_DIR = path.join(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const UNPACKED_DIR = path.join(DIST_DIR, 'sss-extension');
const KEYS_DIR = path.join(ROOT_DIR, 'keys');
const KEY_PATH = path.join(KEYS_DIR, 'sss-extension.pem');

const INCLUDE_ITEMS = [
  'manifest.json',
  'src',
  'lib',
  'assets',
  'icons',
];

const IGNORED_NAMES = new Set(['.DS_Store', 'Thumbs.db']);

function copyFiltered(srcPath, destPath) {
  const stat = fs.statSync(srcPath);
  if (stat.isDirectory()) {
    fs.mkdirSync(destPath, { recursive: true });
    for (const entry of fs.readdirSync(srcPath)) {
      if (IGNORED_NAMES.has(entry) || entry.startsWith('.')) continue;
      copyFiltered(path.join(srcPath, entry), path.join(destPath, entry));
    }
  } else {
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    fs.copyFileSync(srcPath, destPath);
  }
}

function collectFiles(dir, baseDir = dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir)) {
    const full = path.join(dir, entry);
    const stat = fs.statSync(full);
    if (stat.isDirectory()) {
      results.push(...collectFiles(full, baseDir));
    } else {
      results.push(path.relative(baseDir, full));
    }
  }
  return results.sort();
}

function verifyManifestFiles(dir, manifest) {
  const refs = [
    manifest.background?.service_worker,
    manifest.action?.default_popup,
    ...Object.values(manifest.icons || {}),
    ...Object.values(manifest.action?.default_icon || {}),
    ...(manifest.content_scripts || []).flatMap((c) => [...(c.js || []), ...(c.css || [])]),
    ...(manifest.web_accessible_resources || []).flatMap((r) => r.resources || []),
  ].filter(Boolean);

  for (const rel of refs) {
    const full = path.join(dir, rel);
    if (!fs.existsSync(full)) {
      throw new Error(`Missing manifest-referenced file in packed bundle: ${rel}`);
    }
  }
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function findChromeBinary() {
  const candidates = [
    process.env.CHROME_BIN,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    process.env.PROGRAMFILES &&
      path.join(process.env.PROGRAMFILES, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    process.env['PROGRAMFILES(X86)'] &&
      path.join(process.env['PROGRAMFILES(X86)'], 'Google', 'Chrome', 'Application', 'chrome.exe'),
    process.env.LOCALAPPDATA &&
      path.join(process.env.LOCALAPPDATA, 'Google', 'Chrome', 'Application', 'chrome.exe'),
  ].filter(Boolean);

  for (const bin of candidates) {
    if (fs.existsSync(bin)) return bin;
  }
  return null;
}

function createZipArchive(sourceDir, zipPath) {
  if (process.platform !== 'win32') {
    execFileSync('zip', ['-r', '-q', '-X', zipPath, '.'], {
      cwd: sourceDir,
      stdio: 'inherit',
    });
    return;
  }

  // On Windows, build a standard ZIP with forward-slash entry paths for Chrome Web Store compatibility
  const psScript = [
    'Add-Type -AssemblyName System.IO.Compression',
    'Add-Type -AssemblyName System.IO.Compression.FileSystem',
    '$src = (Resolve-Path -LiteralPath $env:SSS_ZIP_SRC).Path',
    '$dst = $env:SSS_ZIP_DST',
    'if (Test-Path -LiteralPath $dst) { Remove-Item -LiteralPath $dst -Force }',
    '$zip = [System.IO.Compression.ZipFile]::Open($dst, [System.IO.Compression.ZipArchiveMode]::Create)',
    'try {',
    '  Get-ChildItem -LiteralPath $src -Recurse -File | ForEach-Object {',
    '    $rel = $_.FullName.Substring($src.Length).TrimStart("\\", "/") -replace "\\\\", "/"',
    '    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $_.FullName, $rel, [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null',
    '  }',
    '} finally {',
    '  $zip.Dispose()',
    '}',
  ].join('; ');

  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
    env: { ...process.env, SSS_ZIP_SRC: sourceDir, SSS_ZIP_DST: zipPath },
    stdio: 'inherit',
  });
}

function packCrx(chromeBin, version) {
  const tmpUserDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chrome-pack-'));
  const defaultCrx = `${UNPACKED_DIR}.crx`;
  const generatedPem = `${UNPACKED_DIR}.pem`;
  const targetCrx = path.join(DIST_DIR, `sss-extension-v${version}.crx`);

  try {
    const args = [
      `--user-data-dir=${tmpUserDataDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      `--pack-extension=${UNPACKED_DIR}`,
    ];
    if (fs.existsSync(KEY_PATH)) {
      args.push(`--pack-extension-key=${KEY_PATH}`);
    }

    execFileSync(chromeBin, args, { stdio: 'ignore' });

    if (!fs.existsSync(defaultCrx)) {
      throw new Error('Chrome did not produce a .crx file.');
    }

    if (!fs.existsSync(KEY_PATH) && fs.existsSync(generatedPem)) {
      fs.mkdirSync(KEYS_DIR, { recursive: true });
      fs.renameSync(generatedPem, KEY_PATH);
      fs.chmodSync(KEY_PATH, 0o600);
    }

    fs.renameSync(defaultCrx, targetCrx);
    fs.chmodSync(targetCrx, 0o644);
    return targetCrx;
  } finally {
    fs.rmSync(tmpUserDataDir, { recursive: true, force: true });
  }
}

function main() {
  const manifestPath = path.join(ROOT_DIR, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const version = manifest.version || '1.0.0';
  const zipName = `sss-extension-v${version}.zip`;
  const zipPath = path.join(DIST_DIR, zipName);

  // 1. Run test suite before packing
  console.log('Running verification tests...');
  execFileSync(process.execPath, [path.join(__dirname, 'test-mapper.js')], {
    cwd: ROOT_DIR,
    stdio: 'inherit',
  });

  // 2. Prepare clean dist directory
  fs.rmSync(DIST_DIR, { recursive: true, force: true });
  fs.mkdirSync(UNPACKED_DIR, { recursive: true });

  // 3. Copy only runtime extension files
  for (const item of INCLUDE_ITEMS) {
    const src = path.join(ROOT_DIR, item);
    if (!fs.existsSync(src)) {
      throw new Error(`Expected extension asset missing: ${item}`);
    }
    copyFiltered(src, path.join(UNPACKED_DIR, item));
  }

  // 4. Verify all manifest references inside unpacked bundle
  verifyManifestFiles(UNPACKED_DIR, manifest);

  // 5. Create zip archive with manifest.json at archive root (Chrome Web Store + shareable format)
  createZipArchive(UNPACKED_DIR, zipPath);

  // 6. Create signed .crx package using Chrome (reuses keys/sss-extension.pem to keep a stable Extension ID)
  const chromeBin = findChromeBinary();
  let crxPath = null;
  if (chromeBin) {
    crxPath = packCrx(chromeBin, version);
  } else {
    console.warn('Chrome binary not found; skipped .crx generation (set CHROME_BIN to enable).');
  }

  const packedFiles = collectFiles(UNPACKED_DIR);
  const zipSize = fs.statSync(zipPath).size;

  console.log('\nExtension packed successfully!');
  console.log(`  Name:            ${manifest.name}`);
  console.log(`  Version:         ${version}`);
  console.log(`  Files included:  ${packedFiles.length}`);
  console.log(`  Unpacked folder: ${UNPACKED_DIR}`);
  console.log(`  Zip package:     ${zipPath} (${formatBytes(zipSize)})`);
  if (crxPath) {
    const crxSize = fs.statSync(crxPath).size;
    console.log(`  CRX package:     ${crxPath} (${formatBytes(crxSize)})`);
    console.log(`  Signing key:     ${KEY_PATH} (keep private; preserves Extension ID)`);
  }
}

try {
  main();
} catch (err) {
  console.error('Pack failed:', err.message || err);
  process.exit(1);
}
