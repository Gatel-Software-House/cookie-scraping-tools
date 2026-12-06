#!/usr/bin/env node

/**
 * Post-build script to copy assets and finalize dist
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
const publicDir = path.join(rootDir, 'public');

console.log('Post-build: Verifying dist structure...');

// Ensure dist exists
if (!fs.existsSync(distDir)) {
  fs.mkdirSync(distDir, { recursive: true });
}

// Copy icons
const iconsSource = path.join(publicDir, 'icons');
const iconsDest = path.join(distDir, 'icons');

if (fs.existsSync(iconsSource)) {
  if (!fs.existsSync(iconsDest)) {
    fs.mkdirSync(iconsDest, { recursive: true });
  }

  const icons = fs.readdirSync(iconsSource);
  for (const icon of icons) {
    const src = path.join(iconsSource, icon);
    const dest = path.join(iconsDest, icon);
    fs.copyFileSync(src, dest);
    console.log(`  ✓ Copied ${icon}`);
  }
}

// Copy manifest.json
const manifestSource = path.join(publicDir, 'manifest.json');
const manifestDest = path.join(distDir, 'manifest.json');

if (fs.existsSync(manifestSource)) {
  fs.copyFileSync(manifestSource, manifestDest);
  console.log('  ✓ Copied manifest.json');
}

// Verify HTML files are in src directories
const htmlFiles = ['src/popup/index.html', 'src/manager/index.html'];
for (const htmlFile of htmlFiles) {
  const destPath = path.join(distDir, htmlFile);
  if (!fs.existsSync(destPath)) {
    console.warn(`  ⚠ Warning: ${htmlFile} not found in dist`);
  } else {
    console.log(`  ✓ Verified ${htmlFile}`);
  }
}

console.log('Post-build: Complete ✓');
