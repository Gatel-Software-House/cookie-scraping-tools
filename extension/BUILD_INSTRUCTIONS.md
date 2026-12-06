# 🚀 Panduan Build dan Instalasi

## Semua Error TypeScript Telah Diperbaiki ✅

TypeScript type checking sekarang bersih (0 errors). Semua file sudah siap untuk di-build.

---

## 📋 Langkah Build dan Instalasi

### 1. Install Dependencies

Buka terminal (PowerShell, Git Bash, atau Command Prompt) di folder project:

```bash
cd "D:\CODING\extention-export-cookie"
npm install
```

**Catatan:** Proses ini akan mengunduh semua dependencies (~50-100MB) dan memakan waktu 1-3 menit tergantung koneksi internet.

---

### 2. Jalankan TypeScript Type Check (Opsional)

Verifikasi tidak ada error TypeScript:

```bash
npm run typecheck
```

**Expected output:** `(no output)` — artinya 0 errors ✅

---

### 3. Jalankan Unit Tests (Opsional)

Jalankan 50 unit tests:

```bash
npm test
```

**Expected output:**
```
✓ tests/unit/validation.test.ts (18 tests)
✓ tests/unit/identity.test.ts (7 tests)
✓ tests/unit/scope.test.ts (8 tests)
✓ tests/unit/cookie-mapper.test.ts (7 tests)
✓ tests/unit/redaction.test.ts (10 tests)

Test Files  5 passed (5)
     Tests  50 passed (50)
```

---

### 4. Build Production

Build extension untuk produksi:

```bash
npm run build
```

**Expected output:**
```
✓ built in XXXms
Post-build: Verifying dist structure...
  ✓ Copied icon16.svg
  ✓ Copied icon48.svg
  ✓ Copied icon128.svg
  ✓ Copied manifest.json
  ✓ Verified src/popup/index.html
  ✓ Verified src/manager/index.html
Post-build: Complete ✓
```

**Output:** Folder `dist/` berisi extension yang siap dipasang.

---

### 5. Load Extension di Browser

#### **Chrome / Edge:**

1. Buka browser dan navigate ke:
   - Chrome: `chrome://extensions/`
   - Edge: `edge://extensions/`

2. **Enable Developer Mode** (toggle di pojok kanan atas)

3. Klik **"Load unpacked"**

4. Pilih folder: `D:\CODING\extention-export-cookie\dist`

5. Extension akan muncul di toolbar dengan icon cookie 🍪

---

## 🧪 Testing Extension

### Export Cookies

1. Buka website (misalnya `https://example.com`)
2. Klik icon extension di toolbar
3. Pilih scope: "URL ini saja" / "Seluruh hostname" / "Domain & subdomain"
4. Klik **"Export Cookies"**
5. File JSON akan terdownload otomatis

### Import Cookies

1. Klik icon extension → **"Open Import Manager"**
2. Drag & drop file JSON backup atau klik **"Pilih File"**
3. Review preview table:
   - Periksa domain yang akan diimpor
   - Pilih target cookie store
   - Pilih strategi konflik
4. Klik **"Berikan Izin Domain"** jika muncul warning izin
5. Klik **"Terapkan Import"**
6. Lihat hasil dan download laporan jika perlu

---

## 🛠️ Development Mode (Opsional)

Untuk development dengan auto-rebuild saat file berubah:

```bash
npm run dev
```

Kemudian reload extension di `chrome://extensions/` setiap kali kode berubah.

---

## ⚠️ Troubleshooting

### Build Errors

**"Cannot find module 'tldts'"**
- Solution: `npm install` untuk install dependencies

**"Permission denied" saat build**
- Solution: Tutup browser atau extension sebelum rebuild

### Extension Errors

**"Permission denied" saat export**
- Solution: Klik tombol "Berikan Izin Domain" atau reload extension

**"Manifest not found" saat load**
- Solution: Pastikan memilih folder `dist`, bukan root folder

**Cookies tidak muncul setelah import**
- Periksa hasil import untuk melihat status "failed" atau "invalid"
- Browser mungkin menolak cookie (prefix rules, secure requirements)
- Refresh halaman target

---

## 📊 Expected File Structure in `dist/`

Setelah build berhasil:

```
dist/
├── icons/
│   ├── icon16.svg
│   ├── icon48.svg
│   └── icon128.svg
├── src/
│   ├── popup/
│   │   └── index.html
│   └── manager/
│       └── index.html
├── assets/
│   ├── popup-[hash].js
│   ├── popup-[hash].css
│   ├── manager-[hash].js
│   └── manager-[hash].css
├── manifest.json
└── service-worker.js
```

---

## 📚 Resources

- **README.md** — Panduan lengkap fitur dan penggunaan
- **COMPATIBILITY.md** — Kompatibilitas browser dan batasan API
- **TEST_REPORT.md** — Laporan hasil pengujian
- **plan.md** — Spesifikasi lengkap proyek

---

## ✅ Checklist Sebelum Menggunakan

- [ ] `npm install` selesai tanpa error
- [ ] `npm run typecheck` menunjukkan 0 errors
- [ ] `npm test` menunjukkan 50 tests passed
- [ ] `npm run build` berhasil membuat folder `dist/`
- [ ] Extension ter-load di `chrome://extensions/` tanpa error
- [ ] Popup terbuka dan menampilkan hostname saat ini
- [ ] Import manager terbuka di tab baru

---

## 🎯 Fitur Utama

✅ Export cookies (URL / hostname / domain scope)  
✅ Import cookies dengan dry-run preview  
✅ Conflict resolution (skip / overwrite)  
✅ Post-write verification  
✅ Support HttpOnly, Secure, SameSite, CHIPS  
✅ Permission-based access control  
✅ Value masking di UI  
✅ Export/import laporan sanitized  
✅ UI Bahasa Indonesia  

---

## 📞 Support

Jika mengalami masalah:
1. Periksa console browser (`F12` → Console tab)
2. Periksa console extension background (`chrome://extensions/` → Details → Inspect views: service worker)
3. Review error message dan cek troubleshooting di atas

---

**🎉 Extension Cookie Manager Chromium MV3 siap digunakan!**
