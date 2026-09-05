import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const standaloneDir = path.join(rootDir, '.next', 'standalone');
const staticSrc = path.join(rootDir, '.next', 'static');
const staticDest = path.join(standaloneDir, '.next', 'static');
const publicSrc = path.join(rootDir, 'public');
const publicDest = path.join(standaloneDir, 'public');

/**
 * Prune incompatible native binaries and foreign platform packages from standalone
 * directory to prevent linuxdeploy / AppImage bundling errors (e.g. missing libc.musl).
 */
function pruneIncompatibleAssets(baseDir) {
  if (!fs.existsSync(baseDir)) return;

  const currentPlatform = process.platform; // 'linux', 'win32', 'darwin'
  const currentArch = process.arch;         // 'x64', 'arm64', etc.

  console.log(`[Standalone] Pruning incompatible assets for ${currentPlatform}-${currentArch} in ${baseDir}...`);

  let prunedCount = 0;

  // 1. Explicitly clean @img directory (sharp optional dependencies)
  const imgDir = path.join(baseDir, 'node_modules', '@img');
  if (fs.existsSync(imgDir)) {
    const entries = fs.readdirSync(imgDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const pkgName = entry.name; // e.g. "sharp-linuxmusl-x64", "sharp-linux-x64", "sharp-win32-x64"

      // Only check and prune sharp-* native binary packages, ignore pure JS packages like @img/colour
      if (!pkgName.startsWith('sharp-')) continue;

      let isNeeded = false;
      if (currentPlatform === 'linux') {
        // AppImage / standard Linux builds are glibc. Never keep musl packages!
        isNeeded = pkgName === `sharp-linux-${currentArch}`;
      } else if (currentPlatform === 'win32') {
        isNeeded = pkgName === `sharp-win32-${currentArch}`;
      } else if (currentPlatform === 'darwin') {
        isNeeded = pkgName === `sharp-darwin-${currentArch}`;
      }

      if (!isNeeded) {
        const toRemove = path.join(imgDir, pkgName);
        fs.rmSync(toRemove, { recursive: true, force: true });
        console.log(`[Standalone] Removed incompatible sharp package: @img/${pkgName}`);
        prunedCount++;
      }
    }
  }

  // 2. Generic traversal of node_modules for incompatible native binaries or foreign packages
  const nodeModulesDir = path.join(baseDir, 'node_modules');
  if (fs.existsSync(nodeModulesDir)) {
    const walk = (dir) => {
      let items;
      try {
        items = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }

      for (const item of items) {
        const fullPath = path.join(dir, item.name);
        const lowerName = item.name.toLowerCase();

        if (item.isDirectory()) {
          if (item.name === '.git' || item.name === '.bin') continue;

          let shouldRemoveDir = false;

          if (currentPlatform === 'linux') {
            // Unconditionally remove any directory containing 'musl'
            if (lowerName.includes('musl')) {
              shouldRemoveDir = true;
            } else if (
              lowerName.includes('-darwin-') || lowerName.endsWith('-darwin') ||
              lowerName.includes('-win32-') || lowerName.endsWith('-win32') ||
              (currentArch === 'x64' && (
                lowerName.includes('-arm64') || lowerName.includes('-armv7') || lowerName.includes('-ia32')
              ))
            ) {
              shouldRemoveDir = true;
            }
          } else if (currentPlatform === 'win32') {
            if (
              lowerName.includes('musl') ||
              lowerName.includes('-linux-') || lowerName.endsWith('-linux') ||
              lowerName.includes('-darwin-') || lowerName.endsWith('-darwin') ||
              (currentArch === 'x64' && (lowerName.includes('-arm64') || lowerName.includes('-ia32')))
            ) {
              shouldRemoveDir = true;
            }
          } else if (currentPlatform === 'darwin') {
            if (
              lowerName.includes('musl') ||
              lowerName.includes('-linux-') || lowerName.endsWith('-linux') ||
              lowerName.includes('-win32-') || lowerName.endsWith('-win32')
            ) {
              shouldRemoveDir = true;
            }
          }

          if (shouldRemoveDir) {
            fs.rmSync(fullPath, { recursive: true, force: true });
            console.log(`[Standalone] Removed foreign directory: ${path.relative(baseDir, fullPath)}`);
            prunedCount++;
            continue;
          }

          walk(fullPath);
        } else if (item.isFile()) {
          let shouldRemoveFile = false;

          if (currentPlatform === 'linux') {
            if (
              lowerName.endsWith('.exe') ||
              lowerName.endsWith('.dll') ||
              lowerName.endsWith('.dylib') ||
              lowerName.endsWith('.pdb') ||
              ((lowerName.endsWith('.node') || lowerName.endsWith('.so')) && lowerName.includes('musl'))
            ) {
              shouldRemoveFile = true;
            }
          } else if (currentPlatform === 'win32') {
            if (lowerName.endsWith('.so') || lowerName.endsWith('.dylib')) {
              shouldRemoveFile = true;
            }
          } else if (currentPlatform === 'darwin') {
            if (lowerName.endsWith('.exe') || lowerName.endsWith('.dll') || lowerName.endsWith('.so')) {
              shouldRemoveFile = true;
            }
          }

          if (shouldRemoveFile) {
            fs.rmSync(fullPath, { force: true });
            console.log(`[Standalone] Removed foreign file: ${path.relative(baseDir, fullPath)}`);
            prunedCount++;
          }
        }
      }
    };

    walk(nodeModulesDir);
  }

  console.log(`[Standalone] Pruning complete: removed ${prunedCount} incompatible items from ${baseDir}`);
}

if (fs.existsSync(standaloneDir)) {
  if (fs.existsSync(staticSrc)) {
    fs.cpSync(staticSrc, staticDest, { recursive: true });
    console.log('[Standalone] Copied .next/static to .next/standalone/.next/static');
  }
  if (fs.existsSync(publicSrc)) {
    fs.cpSync(publicSrc, publicDest, { recursive: true });
    console.log('[Standalone] Copied public to .next/standalone/public');
  }

  // Prune standalone directory first
  pruneIncompatibleAssets(standaloneDir);

  // Copy to src-tauri/standalone for clean Tauri bundle packaging
  const tauriStandaloneDir = path.join(rootDir, 'src-tauri', 'standalone');
  if (fs.existsSync(tauriStandaloneDir)) {
    fs.rmSync(tauriStandaloneDir, { recursive: true, force: true });
  }
  fs.cpSync(standaloneDir, tauriStandaloneDir, { recursive: true });
  console.log('[Standalone] Copied .next/standalone to src-tauri/standalone for bundle packaging');

  // Prune tauriStandaloneDir to be 100% certain no incompatible assets exist
  pruneIncompatibleAssets(tauriStandaloneDir);

  // Automatically place host platform Node.js binary into src-tauri/binaries
  const binariesDir = path.join(rootDir, 'src-tauri', 'binaries');
  fs.mkdirSync(binariesDir, { recursive: true });
  const nodeBinaryName = process.platform === 'win32' ? 'node.exe' : 'node';
  const targetNodePath = path.join(binariesDir, nodeBinaryName);
  if (!fs.existsSync(targetNodePath) && fs.existsSync(process.execPath)) {
    try {
      fs.copyFileSync(process.execPath, targetNodePath);
      if (process.platform !== 'win32') {
        fs.chmodSync(targetNodePath, 0o755);
      }
      console.log(`[Standalone] Copied Node runtime (${process.execPath}) to ${targetNodePath}`);
    } catch (err) {
      console.warn('[Standalone] Could not copy process.execPath:', err);
    }
  }
}



