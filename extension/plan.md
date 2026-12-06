# Rencana implementasi: Chromium Cookie Export / Import

## Instruksi utama untuk AI-agent

Berperan sebagai senior software engineer. Implementasikan extension Chromium Manifest V3 berdasarkan dokumen ini sampai dapat dipasang, dibangun, dan diuji. Jangan berhenti pada scaffold, pseudocode, atau tombol tanpa fungsi. Baca instruksi repository terlebih dahulu, pertahankan perubahan pengguna, lalu kerjakan setiap fase secara berurutan. Ambil keputusan rutin secara mandiri; dokumentasikan asumsi dan hambatan nyata. Jangan mengklaim suatu pengujian lulus jika belum dijalankan.

Tujuan: pengguna dapat mengekspor dan mengimpor cookie pada situs HTTP/HTTPS yang diizinkan melalui API resmi browser, untuk profil dan akun yang mereka berwenang kelola. Operasi hanya berjalan atas tindakan pengguna. Semua pemrosesan lokal; tanpa backend, telemetri, pengiriman cookie, atau akses ke profil browser lain.

Definisi kualitas: tidak ada kegagalan diam-diam, perubahan di luar cakupan, atau klaim sukses tanpa verifikasi. Jangan menjanjikan “semua website, 100% tanpa kesalahan”. Browser, kebijakan organisasi, versi API, dan server situs tetap dapat membatasi hasil.

## 1. Batas produk dan kompatibilitas

- Target utama: Chrome dan Edge desktop berbasis Chromium. Catat versi aktual yang diuji. Browser Chromium lain hanya dinyatakan didukung setelah pengujian.
- Gunakan `chrome.cookies`, bukan `document.cookie`, untuk membaca dan menulis cookie termasuk HttpOnly bila API dan izin memungkinkan.
- Dukung cookie session/persistent, host-only/domain, Secure, HttpOnly, SameSite, path, serta cookie partitioned/CHIPS pada browser yang menyediakan API terkait.
- UI default bekerja pada situs tab aktif. Sediakan pemilihan domain, ekspor beberapa situs yang telah diizinkan, dan ekspor semua situs yang dapat diakses hanya setelah pilihan eksplisit pengguna.
- Bedakan cakupan “cookie yang berlaku untuk URL ini”, “hostname ini”, dan “domain beserta subdomain”. Tampilkan cakupan sebelum operasi. Jangan memakai `getAll({url})` sebagai satu-satunya cara mengekspor semua path suatu domain.
- Situs berizin tidak berarti semua cookie situs dapat dipulihkan identik. Laporkan atribut yang tidak tersedia melalui API publik.
- Tidak memindahkan localStorage, IndexedDB, sessionStorage, cache, password, passkey, atau token di luar cookie.
- Cookie berhasil ditulis tidak menjamin login berhasil. Sesi dapat kedaluwarsa, dicabut, terikat perangkat, atau memerlukan state lain.
- Halaman internal seperti `chrome://`, `edge://`, dan skema non-HTTP(S) mendapatkan pesan unsupported yang jelas.
- Incognito adalah konteks terpisah, hanya jika extension diizinkan pengguna dan telah diuji. Jangan mencampur regular/incognito secara otomatis.

## 2. Verifikasi dokumentasi sebelum coding

Akses dokumentasi online tidak berhasil pada saat rencana ini disusun. Agent wajib memverifikasi dokumentasi resmi berikut sebelum menetapkan minimum browser version dan perilaku API:

- https://developer.chrome.com/docs/extensions/reference/api/cookies
- https://developer.chrome.com/docs/extensions/reference/api/permissions
- https://developer.chrome.com/docs/extensions/develop/concepts/declare-permissions
- https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle
- https://developer.chrome.com/docs/extensions/reference/manifest/incognito
- https://developer.chrome.com/docs/extensions/develop/migrate/remote-hosted-code

Periksa khusus: bentuk `partitionKey`, `topLevelSite`, `hasCrossSiteAncestor`, default filter partitioned/unpartitioned pada `getAll`, dukungan `set/remove`, perilaku store, dan versi minimum setiap fitur. Jangan mengasumsikan `getAll({})` mencakup seluruh partisi. Jangan membuang partition key agar impor seolah berhasil. Pilih minimum versi yang mencakup fitur inti, lalu tangani runtime yang tidak mendukung fitur dengan penolakan yang informatif.

## 3. Stack dan struktur

Gunakan TypeScript strict, Vite, UI HTML/CSS sederhana, Vitest untuk unit test, dan Playwright dengan Chromium persistent context untuk integration/E2E extension bila lingkungan mendukung. Pin dependency melalui lockfile. Semua kode dan asset dibundel lokal; tanpa remote script, eval, CDN runtime, atau inline JavaScript.

Struktur yang disarankan:

```text
src/
  background/service-worker.ts
  popup/
  manager/                  # halaman extension untuk operasi panjang
  core/schema.ts
  core/validation.ts
  core/identity.ts
  core/scope.ts
  core/cookie-mapper.ts
  core/export.ts
  core/import-plan.ts
  core/import-executor.ts
  core/verification.ts
  core/errors.ts
  platform/cookies.ts
  platform/permissions.ts
  platform/stores.ts
  security/redaction.ts
tests/unit/
tests/integration/
tests/e2e/
tests/fixtures/
public/manifest.json
README.md
COMPATIBILITY.md
TEST_REPORT.md
```

Adapter API harus bisa dimock, tetapi pengujian mock tidak menggantikan pengujian browser nyata.

## 4. Permissions dan keamanan data

- Izin inti `cookies`; gunakan `activeTab` jika diperlukan untuk memilih tab atas gesture pengguna. `activeTab` saja tidak menggantikan host permission untuk cookies.
- Deklarasikan optional host permissions HTTP/HTTPS. Minta origin/domain yang relevan ketika pengguna memilih fitur. Minta cakupan luas hanya ketika pengguna memilih akses semua situs.
- Tambahkan `storage` hanya jika dipakai; jangan meminta `debugger`, `webRequest`, `scripting`, atau `tabs` tanpa kebutuhan yang dibuktikan.
- Tangani penolakan/pencabutan izin sebelum dan selama operasi tanpa merusak state.
- Jangan gunakan content script, akses database cookie sistem operasi, atau bypass kebijakan browser.
- Tampilkan nilai cookie tersamarkan secara default; reveal/copy hanya melalui tindakan eksplisit. Jangan menaruh nilai cookie dalam log, error, analytics, screenshot pengujian, atau laporan hasil.
- Ekspor JSON mengandung rahasia sesi. Beri pemberitahuan singkat sebelum unduhan; jangan otomatis mengunggah atau menyalin cookie ke clipboard.
- Download melalui Blob dan anchor pada halaman extension bila mencukupi; hindari permission downloads yang tidak diperlukan.
- File import diperlakukan sebagai input tidak tepercaya. Gunakan parsing JSON dan schema ketat, batas ukuran/jumlah record, allowlist field, serta rendering teks aman. Jangan melakukan deep merge ke prototype atau `innerHTML` dari input.
- Semua message internal bertipe, divalidasi payload dan sender-nya. Jangan mendefinisikan externally_connectable atau menerima perintah cookie dari website.
- Simpan preferensi nonsensitif saja secara persisten. Raw cookie, preview, dan snapshot rollback berada dalam memori dan dibersihkan setelah operasi/halaman ditutup.

## 5. Format file v1

Gunakan JSON UTF-8 dengan `format: "chromium-cookie-backup"`, `schemaVersion: 1`, `exportedAt` ISO UTC, metadata aplikasi/browser, cakupan ekspor, serta array `cookies`.

Setiap record memuat atribut yang tersedia dari API:

```ts
type CookieRecord = {
  name: string;
  value: string;
  domain: string;
  hostOnly: boolean;
  path: string;
  secure: boolean;
  httpOnly: boolean;
  sameSite: "no_restriction" | "lax" | "strict" | "unspecified";
  session: boolean;
  expirationDate?: number; // epoch dalam detik, bukan milidetik
  storeId: string;        // metadata store asal, bukan tujuan otomatis
  partitionKey?: {
    topLevelSite?: string;
    hasCrossSiteAncestor?: boolean;
  };
};
```

Bentuk partition key final harus cocok dengan API versi target. Record yang tidak dapat direpresentasikan harus ditandai unsupported, tidak diturunkan menjadi cookie unpartitioned.

- Session cookie tidak boleh mendapat expiry buatan. Persistent cookie harus mempunyai expiry finite yang valid.
- Pertahankan name/value apa adanya; jangan URL-decode, trim, atau mengubah encoding otomatis.
- Ekspor ulang stabil dengan urutan deterministik. Tidak perlu mengubah bytes nilai demi normalisasi.
- Identitas perbandingan internal mencakup target store, partition key lengkap, domain, hostOnly, path, dan name. Verifikasi aturan overwrite browser: jangan menganggap semua variasi hostOnly/domain bisa hidup berdampingan.
- Tolak schema version tidak dikenal. Format pihak ketiga/Netscape di luar MVP; jangan menebak format dari struktur yang mirip.

## 6. Alur ekspor

1. Tentukan tab/situs, cakupan, store aktif, dan izin yang diberikan.
2. Ambil cookie dengan semantik filter yang telah diverifikasi, termasuk partisi yang didukung.
3. Filter batas domain secara benar: `example.com` tidak boleh mencakup `evil-example.com`. Gunakan parser host dan bila perlu public suffix library teruji; jangan menebak registrable domain dari dua label terakhir.
4. Pertahankan metadata asli, seluruh path dalam cakupan, dan bedakan partition key.
5. Tampilkan jumlah cookie/domain, konteks store, serta keterbatasan/hasil parsial. Jika ada scope yang gagal, jangan labeli ekspor sebagai lengkap.
6. Serialisasi dan unduh file bernama aman tanpa token atau nilai cookie di filename.

## 7. Alur impor: preview → apply → verify

### A. Parse dan dry-run

- Batasi MVP pada 10 MiB dan 10.000 record per file; tampilkan alasan penolakan. Jangan melakukan mutation saat parse/preview.
- Validasi tipe, enum, domain, path, expiry, session, partition key, dan kombinasi atribut.
- Tampilkan seluruh domain dalam file, pilih target store yang benar-benar tersedia melalui API, lalu minta izin hanya untuk cakupan yang dipilih.
- `storeId` sumber tidak portabel antarprofil; wajib mapping eksplisit ke store tujuan.
- Susun URL penulisan dari host yang tervalidasi, scheme sesuai atribut, dan path. Gunakan URL parser, uji IDN, IPv4/IPv6, localhost, serta special character pada path. Jangan izinkan username/password atau pemaksaan host lewat input.
- Host-only: omit `domain` saat `cookies.set`. Domain cookie: isi domain sesuai semantik API. Jangan melebarkan cakupan atau mengubah host-only menjadi domain cookie diam-diam.
- Sertakan hanya field yang diterima `cookies.set`; jangan meneruskan `hostOnly`/`session` sebagai field setter.
- Validasi aturan prefix yang diterapkan versi browser target, termasuk `__Secure-`, `__Host-` dan prefix HttpOnly jika didukung. Jangan menghapus prefix atau menurunkan Secure/HttpOnly agar lolos.
- SameSite=None (`no_restriction`) memerlukan Secure sesuai aturan browser. Pertahankan `unspecified`; jangan memaksanya menjadi None.
- Cookie sudah kedaluwarsa default di-skip dengan alasan; jangan memperpanjang expiry otomatis.
- Deteksi duplicate dan konflik dalam file maupun target, termasuk konflik overwrite menurut browser. Konflik ambigu harus diselesaikan sebelum apply.

### B. Kebijakan konflik

- Default **Merge + skip existing**: tambahkan cookie baru, lewati konflik yang sudah ada.
- Pilihan **Merge + overwrite selected**: ganti cookie konflik hanya setelah pengguna melihat preview dan memilihnya.
- Jangan menyediakan clear-all atau penghapusan seluruh cookie browser sebagai bagian dari impor.
- Tampilkan create/update/skip/invalid/unsupported secara terpisah, beserta alasan per record tanpa nilai cookie.
- Sebelum apply, recheck izin dan state target. Jika berubah sejak preview, tandai stale dan hitung ulang; jangan overwrite perubahan baru berdasarkan preview lama.

### C. Eksekusi dan verifikasi

- Kerjakan operasi panjang dari halaman manager yang tetap terbuka, bukan hanya popup yang mudah tertutup. Background menangani routing seperlunya. Jangan mengandalkan global state service worker agar bertahan selamanya.
- Terapkan per cookie secara sequential pada MVP agar konflik dan diagnosis jelas. Sediakan progress dan cancel yang menghentikan pekerjaan berikutnya; perubahan yang sudah terjadi tetap dilaporkan.
- Ambil snapshot nilai target yang akan ditimpa dalam memori sebelum penulisan, jika pengguna mengaktifkan opsi pemulihan.
- Untuk setiap record, tangani Promise rejection/error API, hasil null/tidak sesuai, lalu baca ulang menggunakan store/domain/path/name/partition yang tepat. Jangan memakai `cookies.get` saja bila ada beberapa cookie bernama sama pada path berbeda.
- Bandingkan name/value/domain/hostOnly/path/secure/httpOnly/sameSite/session/expiry/store/partition. Dokumentasikan toleransi expiry numerik yang terbukti perlu; jangan menyembunyikan clamp atau perubahan atribut oleh browser.
- Status akhir per record: created_verified, updated_verified, skipped, invalid, unsupported, failed, atau written_but_mismatch. Cookie yang segera berubah/hilang akibat situs ditandai sebagai kondisi race/mismatch, bukan sukses mutlak.
- Jumlahkan hasil dengan konsisten; setiap record input harus memperoleh satu status terminal. Record yang dibatalkan sebelum ditulis punya alasan skipped/cancelled yang jelas.
- Laporan unduhan hanya berisi identitas minimum, status, dan alasan tersanitasi; tidak menyertakan nilai cookie.
- Jangan auto-refresh website setelah impor. Sediakan tombol refresh atas pilihan pengguna.

### D. Pemulihan best-effort

API cookie tidak menyediakan transaksi atomik. Jangan menjanjikan rollback sempurna.

- MVP boleh memprioritaskan snapshot ekspor sebelum overwrite dan laporan parsial; apabila menyediakan undo, implementasikan hanya terhadap mutation yang tercatat.
- Restore cookie lama hanya jika state saat ini masih cocok dengan hasil yang ditulis operasi ini; jangan menimpa perubahan website yang terjadi kemudian.
- Hapus cookie baru hanya jika identitas persis dapat ditargetkan. `remove` berbasis URL/name dapat ambigu ketika path/domain bertumpuk; uji semantiknya dan tandai unsupported jika penghapusan aman tidak dapat dipastikan.
- Jika halaman ditutup/crash, snapshot in-memory hilang. Jelaskan bahwa operasi bisa sudah sebagian diterapkan dan harus diperiksa ulang; jangan otomatis mengulang batch saat browser dibuka kembali.

## 8. UI minimum

- Popup: situs aktif, status izin, tombol Export dan Open Import Manager.
- Manager: dropzone/file picker, cakupan domain, target store, strategi konflik, tabel preview, Apply, Cancel, progress, hasil, dan download laporan.
- Value disamarkan, dapat diungkap per baris. Tabel mendukung filter status/domain dan pagination untuk ribuan record.
- Pesan Indonesia yang jelas; akses keyboard, label form, fokus error, kontras memadai, dan loading/empty/denied/partial states.
- Cegah double-submit dan dua operasi tulis bersamaan pada konteks/store yang sama. Jangan mengandalkan disabled button saja; pasang guard pada executor.

## 9. Matriks pengujian wajib

Gunakan domain dan akun uji sendiri, profil browser sementara, serta data sintetis. Sediakan fixture HTTP/HTTPS lokal dan server yang menetapkan cookie melalui Set-Cookie agar perilaku browser diuji secara nyata.

| Area | Kasus penting | Kriteria |
| --- | --- | --- |
| Round-trip | export → import ke konteks uji kosong → export | Atribut yang didukung setara; perbedaan dijelaskan |
| Scope | domain, subdomain, domain mirip, path bertingkat | Tidak ada cookie luar cakupan berubah |
| Collision | nama sama pada path/domain berbeda, duplicate file | Target tepat atau konflik ditolak |
| Flags | Secure, HttpOnly, SameSite, prefix | Dipertahankan atau ditolak dengan alasan |
| Waktu | session, persistent, expired, expiry milidetik/invalid | Tidak ada lifetime buatan |
| Partition | partitioned/unpartitioned, top-level site berbeda, ancestor flag | Tidak kehilangan atau menggabungkan partisi |
| Stores | regular, incognito diizinkan/ditolak, store sumber tidak ada | Tidak bocor atau salah mapping |
| Permissions | ditolak, dicabut saat batch, HTTP vs HTTPS | Laporan parsial akurat; tidak hang |
| Input | file rusak, schema asing, oversize, XSS/prototype payload | Tidak ada mutation atau eksekusi input |
| Nilai | kosong, Unicode, karakter khusus, cookie besar | Tidak berubah diam-diam; rejection jelas |
| Lifecycle | popup ditutup, worker restart, manager ditutup, cancel | Tidak ada klaim sukses palsu atau replay otomatis |
| Race | website mengubah cookie selama impor, klik ganda | Konflik terdeteksi; tidak merusak state lain |
| Browser | Chrome dan Edge versi yang dicatat | Smoke test nyata atau status belum teruji |

Tambahkan unit test untuk schema, domain boundary, mapper, identity, dedup, redaction, summary count, dan import planner. Tambahkan integration test terhadap browser nyata untuk set/getAll/remove, izin, HttpOnly, path collision, CHIPS, dan perilaku expiry. Uji besar hanya pada data sintetis dan pastikan UI tidak membeku.

## 10. Fase pengerjaan dan acceptance gate

1. **Discovery:** baca repository; verifikasi dokumentasi; tulis daftar keputusan dan versi target di COMPATIBILITY.md.
2. **Foundation:** scaffold MV3, build production, halaman manager, adapter API, permission flow. Gate: extension ter-load tanpa error.
3. **Core:** schema, validator, scope, mapper, planner dan unit test. Gate: invalid input tidak pernah memanggil setter.
4. **Export:** cakupan, stores, partitions, preview, JSON download. Gate: fixture ekspor lengkap sesuai cakupan.
5. **Import:** dry-run, konflik, sequential apply, verifikasi, cancel, laporan parsial. Gate: round-trip dan failure cases lulus.
6. **Hardening:** lifecycle, race, izin dicabut, input berbahaya, data besar dan log redaction. Gate: tidak ada perubahan di luar cakupan.
7. **Release lokal:** production build, paket ZIP unpacked, README instalasi/penggunaan, compatibility dan laporan pengujian. Publikasi ke extension store tidak termasuk tugas ini.

## 11. Definition of Done dan deliverable

- Source lengkap, lockfile, konfigurasi build, manifest, asset lokal dan dist siap Load unpacked.
- Script `dev`, `build`, `typecheck`, `lint`, `test`, dan `test:e2e` berfungsi sesuai README.
- Tidak ada TODO untuk fitur inti, placeholder sukses, hardcoded token, atau logging cookie value.
- Dry-run tidak mengubah cookie; default merge tidak overwrite cookie konflik; operasi hanya mengenai domain/store yang dipilih.
- Semua keberhasilan yang dilaporkan berasal dari read-back verification. Partial success, unsupported, dan kegagalan ditampilkan dengan benar.
- Izin terbatas pada kebutuhan fitur. Tidak ada transfer cookie melalui jaringan.
- TEST_REPORT.md mencatat perintah, hasil aktual, browser/version, kasus belum diuji, dan keterbatasan lingkungan. Jika browser test terhalang, laporkan blocked dan jangan menyatakan siap produksi.
- README menjelaskan cookie file sensitif, cara grant/revoke izin, arti status, batas portabilitas login, dan cara memasang melalui Load unpacked.
- Ringkasan akhir agent berisi perubahan, lokasi artifact, langkah menjalankan, hasil pengujian aktual, dan keterbatasan tersisa.

Mulai dari fase Discovery, lanjutkan implementasi sampai seluruh gate yang dapat dijalankan selesai. Jika menemukan hambatan, selesaikan bagian lain yang tidak terblokir dan laporkan kebutuhan spesifik untuk melanjutkan.
