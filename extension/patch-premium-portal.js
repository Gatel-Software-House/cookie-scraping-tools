import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

console.log('=== Patching Premium Portal Extensions ===\n');

// Target files to patch
const targets = [
  path.join(__dirname, 'Extension - Premium Portal Extension 3.2.5', 'static', 'background', 'index.js'),
  path.join(__dirname, 'Extension - Premium Portal Extension 3.2.5', 'install-this-folder', 'static', 'background', 'index.js'),
];

let totalPatched = 0;

for (const file of targets) {
  if (!fs.existsSync(file)) {
    console.log(`[SKIP] File not found: ${file}`);
    continue;
  }

  console.log(`[PATCHING] ${file}`);
  let content = fs.readFileSync(file, 'utf8');

  // Fix 1: Extension management URLs array (causes tabs to close when opening chrome://extensions/)
  const oldPattern1 = "_0x5cebd9=[_0x2eace5(0x522),_0x2eace5(0x37e),'edge://extensions/','mises://extensions/']";
  const newPattern1 = "_0x5cebd9=[]";

  if (content.includes(oldPattern1)) {
    content = content.replace(oldPattern1, newPattern1);
    console.log('  ✓ [1/2] Matikan trigger penutup tab saat membuka chrome://extensions/');
    totalPatched++;
  } else {
    console.log('  - Pattern 1 not found (mungkin sudah terpatch)');
  }

  // Fix 2: Auto-disable other extensions (causes Cookie extension to be rejected/disabled)
  // Original: chrome[_0x31d06c(0x422)]['setEnabled'](_0x1633c8['id'],!0x1,()=>_0x2a6b2b());
  const oldPattern2 = "['setEnabled'](_0x1633c8['id'],!0x1,";
  const newPattern2 = "['setEnabled'](_0x1633c8['id'],true,";

  if (content.includes(oldPattern2)) {
    content = content.replace(oldPattern2, newPattern2);
    console.log('  ✓ [2/2] Matikan fitur auto-disable extension lain (sekarang extension cookie bisa di-enable!)');
    totalPatched++;
  } else {
    console.log('  - Pattern 2 not found (mungkin sudah terpatch)');
  }

  // Save changes
  fs.writeFileSync(file, content, 'utf8');
  console.log('  ✓ File saved successfully.\n');
}

console.log(`=== Selesai! ${totalPatched} perbaikan diterapkan ===\n`);
console.log('Langkah penting selanjutnya:');
console.log('1. Buka chrome://extensions/');
console.log('2. Klik tombol reload (⟳) pada:');
console.log('   - Premium Portal Extension');
console.log('   - Premium Portal Extended');
console.log('   - Cookie Export & Import');
console.log('3. Nyalakan extension Cookie Export & Import');
console.log('4. Semua tab sekarang TIDAK AKAN tertutup lagi dan extension cookie BISA AKTIF!');
