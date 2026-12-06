# Troubleshooting Guide

## Masalah Kompatibilitas dengan Extension Lain

### Extension Tidak Bisa Dinyalakan (Disabled)

**Gejala:**
- Extension Cookie Export & Import tidak bisa diaktifkan di `chrome://extensions/`
- Extension otomatis ter-disable setelah beberapa saat
- Terjadi saat extension lain seperti Premium Portal Extended atau Premium Portal Extension aktif

**Penyebab:**
Extension lain dengan permission `management` dapat mengontrol status extension lain di browser. Premium Portal extensions memiliki permission ini dan mungkin secara otomatis men-disable extension cookie-related untuk menghindari konflik.

**Solusi:**

1. **Prioritas Extension (Recommended):**
   - Buka `chrome://extensions/`
   - Jika menggunakan Premium Portal, coba disable sementara saat menggunakan Cookie Export & Import
   - Aktifkan kembali Premium Portal setelah selesai mengelola cookies

2. **Verifikasi Status:**
   - Periksa Console Log di extension (klik "Inspect views: service worker" di halaman extension)
   - Cari pesan warning: `"Extension was disabled externally"`
   - Jika muncul, artinya extension lain men-disable extension ini

3. **Keep-Alive Monitoring:**
   Extension ini sekarang memiliki mekanisme keep-alive yang:
   - Memonitor status setiap 25 detik
   - Mendeteksi jika di-disable oleh extension lain
   - Mencatat log untuk debugging

### Tab Tertutup Saat Membuka Import Manager

**Gejala:**
- Saat klik tombol "Kelola Import" di popup, semua tab browser tertutup
- Terjadi saat extension lain dengan permission `tabs` aktif

**Penyebab:**
Race condition antara `window.close()` dan `chrome.tabs.create()` yang di-intercept oleh extension lain dengan permission `tabs` dan `management`.

**Solusi:**
Versi 1.0.1 telah memperbaiki masalah ini dengan:
- Menghapus `window.close()` eksplisit
- Membuka tab manager langsung dari popup context
- Membiarkan popup tertutup secara natural oleh browser

## Masalah Permission

### Cookie Tidak Bisa Diekspor

**Gejala:**
- Tombol ekspor tidak merespons
- Muncul error "Permission denied" atau "Origin tidak diizinkan"

**Solusi:**
1. Periksa status permission di popup (harus menampilkan ✅)
2. Klik tombol ekspor, browser akan meminta izin akses domain
3. Klik "Allow" pada dialog permission
4. Ulangi ekspor

### Import Gagal dengan Status "unsupported"

**Gejala:**
- Cookie ditandai `unsupported` setelah import
- Cookie HttpOnly atau Secure tidak tertulis

**Penyebab:**
- Cookie dengan flag `HttpOnly` hanya bisa ditulis oleh server, bukan JavaScript
- Cookie dengan flag `Secure` hanya bisa ditulis pada koneksi HTTPS
- Cookie dengan `SameSite=None` tanpa `Secure=true` ditolak browser

**Solusi:**
- HttpOnly cookies: Tidak bisa di-import via extension (keterbatasan browser security)
- Secure cookies pada HTTP: Ubah URL target menjadi HTTPS
- Validasi file backup untuk memastikan atribut cookie valid

## Debugging

### Melihat Log Extension

1. **Service Worker Log:**
   - Buka `chrome://extensions/`
   - Temukan "Cookie Export & Import"
   - Klik "Inspect views: service worker"
   - Buka tab "Console"

2. **Popup/Manager Log:**
   - Buka popup atau manager page
   - Klik kanan > "Inspect" atau tekan F12
   - Buka tab "Console"

### Pesan Error Umum

| Error | Penyebab | Solusi |
|-------|----------|--------|
| `chrome.cookies.set returned null` | Cookie ditolak browser | Periksa atribut Secure, SameSite, domain |
| `Permission denied` | Host permission belum diberikan | Klik Allow pada permission dialog |
| `Protocol chrome:// not supported` | Mencoba akses internal page | Hanya HTTP/HTTPS yang didukung |
| `Verification failed: mismatch` | Cookie tertulis tapi tidak sesuai | Bisa jadi HttpOnly atau Protected cookie |

## Lapor Bug

Jika masalah berlanjut setelah troubleshooting di atas:

1. Kumpulkan informasi:
   - Browser version (chrome://version/)
   - Extension version
   - Log dari Console (screenshot atau copy text)
   - File backup yang menyebabkan error (jika ada)
   - Extension lain yang terpasang (terutama yang punya permission cookies/tabs/management)

2. Buat issue di repository dengan informasi di atas

## Known Limitations

1. **Tidak Bisa Import HttpOnly Cookies:**
   - HttpOnly cookies hanya bisa di-set oleh HTTP response header
   - Extension JavaScript tidak bisa menulis flag HttpOnly
   - Status: Keterbatasan security model browser (by design)

2. **Session Tidak Selalu Aktif Setelah Import:**
   - Server mungkin validasi IP, User-Agent, atau token tambahan
   - localStorage/sessionStorage tidak di-backup oleh extension ini
   - Status: Keterbatasan scope (hanya cookies)

3. **Konflik dengan Extension Manajemen:**
   - Extension dengan permission `management` bisa disable extension lain
   - Status: Keterbatasan Chrome Extension API (tidak ada protection mechanism)
   - Workaround: Disable extension konflik sementara
