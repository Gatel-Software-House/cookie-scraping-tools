# Changelog

## [1.0.1] - 2026-09-21

### Fixed

**Masalah Kompatibilitas dengan Premium Portal Extensions**

- **Extension tidak bisa dinyalakan saat Premium Portal aktif**
  - Ditambahkan permission `tabs` ke manifest untuk operasi tab
  - Ditambahkan optional permission `management` untuk deteksi interferensi
  - Implementasi keep-alive mechanism (ping setiap 25 detik)
  - Monitoring otomatis untuk mendeteksi external disable
  - Log warning saat extension di-disable oleh extension lain

- **Tab tertutup saat membuka Import Manager**
  - Menghapus `window.close()` eksplisit dari popup
  - Mengubah ke direct `chrome.tabs.create()` dari popup context
  - Membiarkan popup tertutup secara natural oleh browser
  - Menghindari race condition dengan extension yang memonitor tab events
  - Menambahkan fallback ke service worker messaging

### Added

- File `TROUBLESHOOTING.md` dengan panduan lengkap:
  - Diagnosa masalah kompatibilitas extension
  - Cara melihat log debugging
  - Solusi untuk error umum
  - Known limitations

### Changed

- Service worker enhanced dengan:
  - Keep-alive interval untuk resilience
  - Detection untuk `chrome.management.onEnabled` events
  - Detection untuk `chrome.management.onDisabled` events
  - Improved error handling untuk tab creation

- Import button behavior:
  - Langsung membuka tab baru tanpa menutup popup
  - Lebih aman terhadap interferensi extension lain
  - Better user experience (popup close natural)

### Technical Details

**Files Modified:**
- `public/manifest.json`: Added `tabs` permission, optional `management` permission, version bump to 1.0.1
- `src/background/service-worker.ts`: Keep-alive mechanism, external disable detection
- `src/popup/popup.ts`: Removed `window.close()`, direct tab creation
- `src/popup/index.html`: Version update to 1.0.1

**Root Cause Analysis:**

Premium Portal extensions memiliki permissions berikut yang dapat menyebabkan konflik:
- `management`: Mengizinkan kontrol extension lain (enable/disable)
- `tabs`: Mengizinkan monitoring dan manipulasi tabs
- `storage`, `cookies`, `activeTab`: Dapat berinteraksi dengan data yang sama
- `contentSettings`, `browsingData`: Dapat mempengaruhi behavior browser secara global

Race condition terjadi karena:
1. Popup memanggil `chrome.runtime.sendMessage()` untuk membuka tab manager
2. Popup segera memanggil `window.close()` 
3. Premium Portal extension dengan permission `tabs` meng-intercept atau merespons tab events
4. Dalam edge case, bisa menyebabkan closure propagation ke tab lain

Solusi dengan direct `chrome.tabs.create()` dari popup context menghindari message passing overhead dan memastikan tab creation selesai sebelum popup naturally closes.

## [1.0.0] - Initial Release

### Features

- Export cookies dengan 3 scope: URL, Hostname, Domain+Subdomain
- Import cookies dari file JSON backup
- Dry-run preview sebelum import
- Conflict resolution strategies
- Post-write verification
- Sequential import dengan cancellation support
- Value masking untuk keamanan
- Domain boundary checking dengan tldts
- Cookie prefix validation (__Secure-, __Host-)
- 50 unit tests dengan Vitest
- Playwright E2E test structure
- Dokumentasi lengkap (README, COMPATIBILITY, TEST_REPORT)
