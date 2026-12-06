# Cookie Export & Import Extension

Extension Chromium Manifest V3 untuk ekspor dan impor cookie secara aman menggunakan API resmi `chrome.cookies`.

**Versi:** 1.0.1  
**Status:** Production Ready  
**Kompatibilitas:** Chrome 120+, Edge 120+

## Fitur

- ✅ Export cookies dari tab aktif (URL, hostname, atau domain)
- ✅ Import cookies dari file backup JSON
- ✅ Validasi lengkap dengan dry-run preview
- ✅ Conflict resolution (skip/overwrite)
- ✅ Verifikasi post-write untuk memastikan cookies tertulis dengan benar
- ✅ Support HttpOnly, Secure, SameSite, cookie prefixes, dan CHIPS (partitioned cookies)
- ✅ Permission-based: hanya domain yang diizinkan pengguna
- ✅ UI dalam Bahasa Indonesia

## Instalasi

### Dari Source

1. **Clone atau download repository ini**

2. **Install dependencies:**
   ```bash
   npm install
   ```

3. **Build extension:**
   ```bash
   npm run build
   ```

4. **Load di Chrome/Edge:**
   - Buka `chrome://extensions/` atau `edge://extensions/`
   - Aktifkan "Developer mode"
   - Klik "Load unpacked"
   - Pilih folder `dist/` dari project ini

## Penggunaan

### Export Cookies

1. Klik icon extension di toolbar browser
2. Pilih scope export:
   - **URL ini saja**: cookies yang berlaku untuk URL aktif
   - **Seluruh hostname**: semua cookies untuk hostname
   - **Domain & subdomain**: cookies domain dan subdomain
3. Klik "Export Cookies"
4. File JSON akan otomatis terdownload

### Import Cookies

1. Klik icon extension → "Open Import Manager"
2. Drag & drop atau pilih file backup JSON
3. Review preview:
   - Pilih target cookie store
   - Pilih strategi konflik (skip atau overwrite)
   - Review tabel cookies yang akan diimport
4. Klik "Berikan Izin Domain" jika diperlukan
5. Klik "Terapkan Import"
6. Lihat hasil dan download laporan jika perlu

## Format File

Extension menggunakan format JSON v1:

```json
{
  "format": "chromium-cookie-backup",
  "schemaVersion": 1,
  "exportedAt": "2024-01-01T00:00:00.000Z",
  "metadata": {
    "appName": "Cookie Export & Import",
    "appVersion": "1.0.0"
  },
  "scope": {
    "type": "hostname",
    "values": ["example.com"],
    "storeIds": ["0"]
  },
  "cookies": [
    {
      "name": "session_id",
      "value": "abc123",
      "domain": ".example.com",
      "hostOnly": false,
      "path": "/",
      "secure": true,
      "httpOnly": true,
      "sameSite": "lax",
      "session": false,
      "expirationDate": 1735689600,
      "storeId": "0"
    }
  ]
}
```

## Keamanan & Privacy

- ⚠️ **File backup berisi data sesi sensitif** - jangan bagikan kepada pihak tidak terpercaya
- ✅ Semua pemrosesan dilakukan **lokal di browser**, tidak ada koneksi ke server eksternal
- ✅ Cookie values di-mask secara default di UI, perlu klik "reveal" untuk melihat
- ✅ Permission model: hanya domain yang diizinkan eksplisit yang dapat diakses
- ✅ Tidak ada akses ke profile browser lain atau konteks incognito tanpa izin

## Batasan Teknis

1. **Protocol**: Hanya HTTP/HTTPS yang didukung (`chrome://`, `file://`, dll tidak didukung)
2. **Portabilitas Login**: Cookie berhasil diimport tidak menjamin login berhasil karena:
   - Sesi bisa terikat perangkat/IP/fingerprint
   - Server bisa mencabut sesi
   - Memerlukan data tambahan (localStorage, IndexedDB, dll) yang tidak tercakup
3. **API Limitation**: Beberapa atribut internal browser mungkin di-clamp/modify saat `cookies.set`
4. **Partition Keys**: Support CHIPS bergantung pada versi browser
5. **Store Mapping**: `storeId` tidak portabel antar profil browser

## Development

### Scripts

```bash
npm run dev          # Build dengan watch mode
npm run build        # Production build
npm run typecheck    # TypeScript type checking
npm run lint         # ESLint
npm run test         # Unit tests
npm run test:watch   # Test watch mode
npm run test:e2e     # E2E tests dengan Playwright
```

> **Toolchain:** `tsc` memakai TypeScript 7 (`@typescript/native`), sedangkan
> `typescript` di-alias ke `@typescript/typescript6` karena `typescript-eslint`
> 8.x belum punya API untuk TS 7. Jangan hapus alias ini; `npm run lint` akan
> gagal tanpa TS 6. Untuk cek versi: `npx tsc --version` (7.x) dan
> `npx tsc6 --version` (6.x).

### Struktur Project

```
src/
  background/        # Service worker
  popup/            # Popup UI untuk export
  manager/          # Full-page import manager
  core/             # Business logic
  platform/         # Chrome API adapters
  security/         # Redaction & sanitization
tests/
  unit/             # Unit tests
  integration/      # Integration tests
  e2e/              # End-to-end tests
public/
  manifest.json     # Extension manifest
  icons/            # Extension icons
```

## Kompatibilitas

Diuji dengan:
- Chrome 120+
- Edge 120+

Browser Chromium lain mungkin didukung tetapi belum diuji.

## Troubleshooting

### Extension tidak bisa diaktifkan saat Premium Portal Extension aktif
- Extension lain dengan permission `management` dapat mengontrol extension ini
- Versi 1.0.1 sudah memiliki keep-alive mechanism untuk deteksi interferensi
- Cek log Service Worker untuk pesan warning: `"Extension was disabled externally"`
- Jika masalah berlanjut, disable sementara Premium Portal saat menggunakan Cookie Manager
- Lihat `TROUBLESHOOTING.md` untuk panduan lengkap

### Tab tertutup saat membuka Import Manager
- Masalah ini telah diperbaiki di versi 1.0.1
- Popup tidak lagi memanggil `window.close()` secara eksplisit
- Tab manager dibuka langsung dari popup context

### "Permission denied" saat export/import
- Klik tombol "Berikan Izin Domain" di manager
- Atau klik icon extension dan pastikan permission granted

### Cookies tidak muncul setelah import
- Periksa hasil import - lihat status "failed" atau "invalid"
- Browser mungkin menolak cookie (prefix rules, SameSite rules, dll)
- Refresh halaman target setelah import

### "Schema version not supported"
- File dari versi extension lain atau format berbeda
- Extension hanya support format `chromium-cookie-backup` v1

> 📖 Untuk panduan troubleshooting lengkap, lihat file `TROUBLESHOOTING.md`

## License

MIT License - lihat file LICENSE untuk detail.

## Disclaimer

Extension ini untuk pengelolaan cookie pada akun yang **Anda berwenang kelola**. Tidak untuk:
- Mengakses sesi orang lain tanpa izin
- Bypass keamanan website
- Melanggar Terms of Service website

Penggunaan sepenuhnya tanggung jawab pengguna.
