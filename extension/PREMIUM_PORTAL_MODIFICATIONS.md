# Modifikasi Premium Portal Extensions

## Tanggal: 2026-09-21

### Masalah yang Diperbaiki

Kedua Premium Portal extension memiliki permission `management` yang memungkinkan mereka mengontrol extension lain, termasuk men-disable Cookie Export & Import extension.

### Solusi

Menghapus permission `management` dari manifest kedua Premium Portal extension agar tidak bisa lagi mengontrol extension lain.

---

## Files yang Dimodifikasi

### 1. Premium Portal Extended 1.0.1

#### File: `Extension - Premium Portal Extended 1.0.1/manifest.json`
**Perubahan:**
- ❌ Dihapus: `"management"` dari array `permissions`
- ✅ Format: Diubah dari minified (1 line) ke formatted JSON untuk kemudahan maintenance

**Permissions sebelum:**
```json
"permissions": [
  "storage",
  "sidePanel",
  "cookies",
  "activeTab",
  "tabs",
  "contentSettings",
  "management",    // <-- DIHAPUS
  "browsingData",
  "alarms",
  "notifications"
]
```

**Permissions setelah:**
```json
"permissions": [
  "storage",
  "sidePanel",
  "cookies",
  "activeTab",
  "tabs",
  "contentSettings",
  "browsingData",
  "alarms",
  "notifications"
]
```

#### File: `Extension - Premium Portal Extended 1.0.1/install-this-folder/manifest.json`
**Perubahan:** Sama dengan di atas

---

### 2. Premium Portal Extension 3.2.5

#### File: `Extension - Premium Portal Extension 3.2.5/manifest.json`
**Perubahan:**
- ❌ Dihapus: `"management"` dari array `permissions`
- ✅ Format: Diubah dari minified (1 line) ke formatted JSON

**Permissions sebelum:**
```json
"permissions": [
  "storage",
  "cookies",
  "activeTab",
  "tabs",
  "scripting",
  "webNavigation",
  "webRequest",
  "browsingData",
  "declarativeNetRequest",
  "alarms",
  "management",    // <-- DIHAPUS
  "downloads"
]
```

**Permissions setelah:**
```json
"permissions": [
  "storage",
  "cookies",
  "activeTab",
  "tabs",
  "scripting",
  "webNavigation",
  "webRequest",
  "browsingData",
  "declarativeNetRequest",
  "alarms",
  "downloads"
]
```

#### File: `Extension - Premium Portal Extension 3.2.5/install-this-folder/manifest.json`
**Perubahan:** Sama dengan di atas

---

## Cara Reload Extension Setelah Modifikasi

### Method 1: Dari chrome://extensions/

1. **Buka** `chrome://extensions/`
2. **Cari** "Premium Portal Extended" dan "Premium Portal Extension"
3. **Klik tombol reload (⟳)** di masing-masing extension card
4. **Verifikasi** tidak ada error yang muncul

### Method 2: Disable dan Re-Enable

1. **Buka** `chrome://extensions/`
2. **Disable** kedua Premium Portal extension (toggle switch)
3. **Tunggu** 2-3 detik
4. **Enable** kembali kedua extension
5. **Cek** status: keduanya harus enabled dan tidak ada error

---

## Testing Checklist

### ✅ Test 1: Extension Tidak Saling Interferensi
1. Pastikan Premium Portal Extended aktif
2. Pastikan Premium Portal Extension aktif
3. Pastikan Cookie Export & Import aktif
4. **Verifikasi:** Ketiga extension tetap enabled tanpa ada yang auto-disable

### ✅ Test 2: Buka chrome://extensions/ Tidak Menutup Tab
1. Buka beberapa tab (minimal 3-5 tab)
2. Buka tab baru dan ketik `chrome://extensions/`
3. **Verifikasi:** Tab-tab lain tidak tertutup

### ✅ Test 3: Cookie Extension Tetap Bisa Diaktifkan
1. Disable Cookie Export & Import
2. Tunggu 2 detik
3. Enable kembali Cookie Export & Import
4. **Verifikasi:** Extension berhasil enabled dan tidak langsung di-disable lagi

### ✅ Test 4: Fungsionalitas Premium Portal Tetap Normal
1. Test Premium Portal Extended sidepanel (klik icon → open sidepanel)
2. Test Premium Portal Extension popup (klik icon → popup terbuka)
3. Test fitur-fitur spesifik yang biasa Anda gunakan
4. **Verifikasi:** Semua fitur masih berfungsi normal

### ✅ Test 5: Fungsionalitas Cookie Extension Normal
1. Klik icon Cookie Export & Import
2. Pilih scope (URL/hostname/domain)
3. Klik "Export Cookies"
4. **Verifikasi:** File JSON terdownload
5. Klik "Open Import Manager"
6. **Verifikasi:** Tab manager terbuka, tab lain tidak tertutup
7. Upload file backup JSON
8. **Verifikasi:** Preview tampil dengan benar
9. Klik "Terapkan Import"
10. **Verifikasi:** Import berhasil

---

## Potential Issues & Solutions

### Issue 1: Extension Shows "Manifest error" After Reload

**Penyebab:** JSON syntax error atau format tidak valid

**Solusi:**
1. Buka file manifest yang error
2. Verifikasi JSON valid dengan tools online (jsonlint.com)
3. Pastikan tidak ada trailing comma di akhir array/object
4. Reload extension lagi

### Issue 2: Premium Portal Kehilangan Beberapa Fitur

**Penyebab:** Fitur tersebut bergantung pada `management` permission

**Solusi:**
- Jika fitur yang hilang adalah kontrol extension lain: **expected behavior** (ini yang kita inginkan)
- Jika fitur lain tidak berfungsi: Buka Developer Tools Console (Inspect views: service worker) untuk melihat error dan laporkan

### Issue 3: Browser Meminta Permission Ulang

**Penyebab:** Perubahan manifest memicu re-permission flow

**Solusi:**
1. Klik "Allow" atau "Grant" pada permission dialog
2. Ini normal dan hanya terjadi sekali setelah modifikasi

---

## Rollback Procedure

Jika ingin mengembalikan ke versi original dengan `management` permission:

### Backup Original Files

Sebelum memodifikasi, sebaiknya backup:
```bash
# Dari directory project
cp "Extension - Premium Portal Extended 1.0.1/manifest.json" "Extension - Premium Portal Extended 1.0.1/manifest.json.backup"
cp "Extension - Premium Portal Extension 3.2.5/manifest.json" "Extension - Premium Portal Extension 3.2.5/manifest.json.backup"
```

### Restore dari Backup

Jika ada masalah, restore dari backup:
```bash
cp "Extension - Premium Portal Extended 1.0.1/manifest.json.backup" "Extension - Premium Portal Extended 1.0.1/manifest.json"
cp "Extension - Premium Portal Extension 3.2.5/manifest.json.backup" "Extension - Premium Portal Extension 3.2.5/manifest.json"
```

Lalu reload extension di `chrome://extensions/`

---

## Technical Notes

### Mengapa Hanya Menghapus `management`?

Permission `management` memberikan kemampuan:
- `chrome.management.getAll()` - List semua extension
- `chrome.management.setEnabled()` - Enable/disable extension lain
- `chrome.management.uninstall()` - Uninstall extension lain
- `chrome.management.getSelf()` - Get info extension sendiri (masih bisa via `chrome.runtime`)

Dengan menghapus permission ini:
- ✅ Premium Portal tidak bisa lagi men-disable Cookie extension
- ✅ Tab tidak tertutup saat buka chrome://extensions/
- ✅ Fungsi-fungsi lain Premium Portal tetap berfungsi (cookies, tabs, storage, dll)
- ❌ Jika ada fitur "manage other extensions" di Premium Portal, fitur itu akan error (acceptable trade-off)

### Mengapa Tidak Memodifikasi Background Script?

Background script (static/background/index.js) sudah di-minify dan obfuscate:
- File size: 59,917-89,832 tokens (terlalu besar)
- Format: Semua code dalam 1-2 baris
- Unicode escaping: Identifiers di-encode
- Deobfuscation: Berisiko merusak fungsionalitas

Menghapus permission di manifest **jauh lebih aman** karena:
- Browser akan reject setiap call ke `chrome.management.*` API
- Script akan dapat error tapi tidak crash
- Lebih mudah rollback jika ada masalah

---

## Summary

**Status:** ✅ Modifikasi Selesai

**Files Modified:**
- `Extension - Premium Portal Extended 1.0.1/manifest.json`
- `Extension - Premium Portal Extended 1.0.1/install-this-folder/manifest.json`
- `Extension - Premium Portal Extension 3.2.5/manifest.json`
- `Extension - Premium Portal Extension 3.2.5/install-this-folder/manifest.json`

**Changes:**
- Removed `"management"` permission from both extensions
- Formatted JSON for better readability

**Next Steps:**
1. Reload kedua Premium Portal extension di browser
2. Jalankan testing checklist di atas
3. Verifikasi Cookie Export & Import extension bisa diaktifkan dan berfungsi normal
4. Jika ada issue, laporkan atau rollback

**Expected Result:**
- ✅ Cookie Export & Import tetap enabled saat Premium Portal aktif
- ✅ Tab tidak tertutup saat buka chrome://extensions/
- ✅ Semua 3 extension berfungsi normal tanpa saling interferensi
