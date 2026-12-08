#!/usr/bin/env python3
"""
Klien login premiumportal.id yang tahan Cloudflare.

Kenapa tidak pakai Playwright/browser: endpoint login portal ini (Next.js
Server Action) di-blok Cloudflare bot-management untuk permintaan yang
berasal dari Chromium yang dikendalikan otomatisasi (headless ATAU headed),
walau halaman login-nya sendiri bisa termuat. curl_cffi meniru TLS/JA3
fingerprint Chrome asli sehingga lolos pemeriksaan tsb.

Catatan penting hasil riset:
- Hash header `next-action` berubah tiap kali Next.js di-build ulang, jadi
  TIDAK boleh di-hardcode -> selalu digali ulang dari bundle JS yang sedang
  live (lihat find_action()).
- Satu `requests.Session()` (satu koneksi/TLS context) harus dipakai dari
  awal (GET apapun) sampai pemanggilan action; sesi baru yang langsung
  POST tanpa GET apa pun lebih dulu akan ditolak 401 oleh backend meskipun
  token valid.

Protokol CLI: baca satu baris JSON dari stdin, tulis satu baris JSON ke stdout.

Mode default (tanpa "mode", dipakai worker.ts/refresh.ts) -- login premiumportal.id:
Input : {"email": str, "password": str, "accessToken": str|null}
Output: {"ok": true, "accessToken": str, "refreshToken": str,
         "premiumExpiresAt": str|null, "packageName": str|null,
         "relogged": bool}
      | {"ok": false, "error": str}

Mode "list-account" -- app bertipe "list" (mis. Bloomberg, Consensus): beberapa
item membagikan 1 KUMPULAN akun yang sama, ditampilkan di
premiumportal.id/list-account/{slug} (bukan lewat consumer-api/ekstensi,
makanya pakai Server Action Next.js yang sama seperti login, bukan
Authorization: Bearer). Ditemukan dengan membongkar JS chunk halaman
/list-account/{slug} itu sendiri: hook query-nya langsung menyebut nama
Server Action "getListAccount", dipanggil dengan 1 argumen {type: slug}.
Input : {"mode":"list-account","accessToken":str,"type":str}
         (type = potongan path terakhir dari url app, mis. app.url
         "https://premiumportal.id/list-account/consensus" -> type="consensus")
Output: {"ok":true,"accounts":[{"itemId":str,"itemName":str|null,"username":str|null,
                                 "password":str|null,"url":str|null,"isActive":bool}]}
      | {"ok":false,"error":str}

Mode "manual-account" -- app bertipe "link" yang ternyata memakai halaman
/manual-account/{service} (mis. Gemini AI, Vision+). Halaman ini BUKAN
consumer-api: akunnya diambil lewat Server Action Next.js "getUserAccounts"
yang dipanggil dengan nama service (mis. "Gemini AI"). Ditemukan dengan
membongkar JS chunk halaman manual-account: hook useUserAccounts() memanggil
getUserAccounts(service) -> {success, data:{data:{items:[{_id,username,
password}], type:{name,url,logo,_id}}}}. Server Action yang sama dipakai
tombol "Submit Request" (requestManualAccount) dan "logManualAccount".
Input : {"mode":"manual-account","accessToken":str,"type":str}
         (type = potongan path terakhir url app yang sudah di-decode, mis.
         ".../manual-account/Gemini%20AI" -> type="Gemini AI")
Output: {"ok":true,"accounts":[...format sama seperti list-account...]}
      | {"ok":false,"error":str}
"""
import sys
import json
import re
from urllib.parse import quote

from curl_cffi import requests

BASE = "https://premiumportal.id"
UA_IMPERSONATE = "chrome120"


def find_action(session: "requests.Session", path: str, action_name: str) -> str | None:
    r = session.get(f"{BASE}{path}", timeout=20)
    chunk_paths = sorted(set(re.findall(r"/_next/static/chunks/[A-Za-z0-9._-]+\.js", r.text)))
    pattern = re.compile(r'\("([a-f0-9]{30,50})"[^()]*,"' + re.escape(action_name) + r'"\)')
    for chunk in chunk_paths:
        body = session.get(f"{BASE}{chunk}", timeout=20).text
        m = pattern.search(body)
        if m:
            return m.group(1)
    return None


def call_action(session, referer_path, action_name_hash, args):
    headers = {
        "accept": "text/x-component",
        "content-type": "text/plain;charset=UTF-8",
        "next-action": action_name_hash,
        "referer": f"{BASE}{referer_path}",
        "origin": BASE,
    }
    r = session.post(f"{BASE}{referer_path}", headers=headers, data=json.dumps(args), timeout=25)
    return r


def extract_data_line(body: str) -> dict | None:
    """RSC flight payload: cari baris '<id>:{...}' yang berisi {"success":...}."""
    for line in body.split("\n"):
        idx = line.find(":{")
        if idx == -1 or idx > 4:
            continue
        candidate = line[idx + 1 :]
        if '"success"' not in candidate:
            continue
        try:
            return json.loads(candidate)
        except json.JSONDecodeError:
            continue
    return None


def get_packages(session) -> dict:
    """Panggil getUserPackages di halaman dashboard; mengembalikan dict parsed."""
    pkg_hash = find_action(session, "/dashboard", "getUserPackages")
    if not pkg_hash:
        return {"success": False, "errors": "getUserPackages action not found (site markup changed?)"}
    r = call_action(session, "/dashboard", pkg_hash, [])
    parsed = extract_data_line(r.text)
    if parsed is None:
        return {"success": False, "errors": f"unexpected response (status {r.status_code})"}
    return parsed


def get_list_account(session, type_slug: str) -> dict:
    """GET /list-account/{slug} punya tombol "LIST AKUN {SLUG}" yang memanggil
    Server Action getListAccount({type: slug}) -> {success, data:{data:[...]}}."""
    path = f"/list-account/{type_slug}"
    action_hash = find_action(session, path, "getListAccount")
    if not action_hash:
        return {"success": False, "errors": "getListAccount action not found (site markup changed?)"}
    r = call_action(session, path, action_hash, [{"type": type_slug}])
    parsed = extract_data_line(r.text)
    if parsed is None:
        return {"success": False, "errors": f"unexpected response (status {r.status_code})"}
    return parsed


def get_manual_account(session, service_name: str) -> dict:
    """GET /manual-account/{service} memanggil Server Action getUserAccounts(service)
    -> {success, data:{data:{items:[...], type:{...}}}}. Lihat catatan mode
    "manual-account" di docstring atas."""
    path = "/manual-account/" + quote(service_name, safe="")
    action_hash = find_action(session, path, "getUserAccounts")
    if not action_hash:
        return {"success": False, "errors": "getUserAccounts action not found (site markup changed?)"}
    r = call_action(session, path, action_hash, [service_name])
    parsed = extract_data_line(r.text)
    if parsed is None:
        return {"success": False, "errors": f"unexpected response (status {r.status_code})"}
    return parsed


def do_login(session, email, password) -> dict:
    login_hash = find_action(session, "/auth/login", "loginAction")
    if not login_hash:
        return {"ok": False, "error": "loginAction hash not found (login markup changed?)"}
    r = call_action(session, "/auth/login", login_hash, [{"email": email, "password": password}, {"publicIp": "0.0.0.0"}])
    m = re.search(r'"accessToken":"(.*?)"', r.text)
    m2 = re.search(r'"refreshToken":"(.*?)"', r.text)
    if not m:
        msg = "Wrong email or password, or the account is blocked."
        err_m = re.search(r'"errors":"(.*?)"', r.text)
        if err_m:
            msg = err_m.group(1)
        return {"ok": False, "error": msg}
    return {"ok": True, "accessToken": m.group(1), "refreshToken": m2.group(1) if m2 else None}


def run_list_account(req: dict):
    access_token = req.get("accessToken")
    type_slug = req.get("type")
    if not access_token or not type_slug:
        print(json.dumps({"ok": False, "error": "accessToken and type are required"}))
        return
    session = requests.Session(impersonate=UA_IMPERSONATE)
    session.cookies.set("accessToken", access_token, domain="premiumportal.id")
    try:
        res = get_list_account(session, type_slug)
    except Exception as e:  # noqa: BLE001
        print(json.dumps({"ok": False, "error": f"{type(e).__name__}: {e}"}))
        return
    if not res.get("success"):
        print(json.dumps({"ok": False, "error": res.get("errors") or "failed to load the account list"}))
        return
    rows = ((res.get("data") or {}).get("data")) or []
    accounts = [
        {
            "itemId": row.get("_id"),
            "itemName": row.get("itemName"),
            "username": row.get("username"),
            "password": row.get("password"),
            "url": row.get("url"),
            "isActive": bool(row.get("isActive", True)),
        }
        for row in rows
        if row.get("_id")
    ]
    print(json.dumps({"ok": True, "accounts": accounts}))


def run_manual_account(req: dict):
    access_token = req.get("accessToken")
    service_name = req.get("type") or req.get("service")
    if not access_token or not service_name:
        print(json.dumps({"ok": False, "error": "accessToken and type are required"}))
        return
    session = requests.Session(impersonate=UA_IMPERSONATE)
    session.cookies.set("accessToken", access_token, domain="premiumportal.id")
    try:
        res = get_manual_account(session, service_name)
    except Exception as e:  # noqa: BLE001
        print(json.dumps({"ok": False, "error": f"{type(e).__name__}: {e}"}))
        return
    if not res.get("success"):
        print(json.dumps({"ok": False, "error": res.get("errors") or "failed to load manual accounts"}))
        return
    payload = ((res.get("data") or {}).get("data")) or {}
    rows = payload.get("items") or []
    type_data = payload.get("type") or {}
    service_label = type_data.get("name") or service_name
    accounts = []
    for i, row in enumerate(rows):
        if not row.get("_id"):
            continue
        accounts.append(
            {
                "itemId": row.get("_id"),
                "itemName": row.get("itemName") or f"{service_label} {i + 1}",
                "username": row.get("username"),
                "password": row.get("password"),
                "url": row.get("url"),
                "isActive": bool(row.get("isActive", True)),
            }
        )
    print(json.dumps({"ok": True, "accounts": accounts}))


def main():
    raw = sys.stdin.read()
    try:
        req = json.loads(raw)
    except json.JSONDecodeError:
        print(json.dumps({"ok": False, "error": "stdin input is not valid JSON"}))
        return

    if req.get("mode") == "list-account":
        run_list_account(req)
        return
    if req.get("mode") == "manual-account":
        run_manual_account(req)
        return

    email = req.get("email")
    password = req.get("password")
    access_token = req.get("accessToken")

    session = requests.Session(impersonate=UA_IMPERSONATE)
    relogged = False

    try:
        if access_token:
            session.cookies.set("accessToken", access_token, domain="premiumportal.id")
            pkg = get_packages(session)
            if not pkg.get("success"):
                access_token = None  # token basi/invalid -> paksa login ulang di bawah

        if not access_token:
            if not email or not password:
                print(json.dumps({"ok": False, "error": "accessToken is empty and no email/password was given"}))
                return
            login_res = do_login(session, email, password)
            if not login_res.get("ok"):
                print(json.dumps({"ok": False, "error": login_res.get("error", "login failed")}))
                return
            access_token = login_res["accessToken"]
            refresh_token = login_res.get("refreshToken")
            session.cookies.set("accessToken", access_token, domain="premiumportal.id")
            relogged = True
            pkg = get_packages(session)
        else:
            refresh_token = None  # token lama dipakai ulang; refreshToken tidak kita ketahui lagi di sini

        if not pkg.get("success"):
            print(json.dumps({"ok": False, "error": pkg.get("errors", "failed to get account status")}))
            return

        data = pkg.get("data", {}).get("data", {}) if isinstance(pkg.get("data"), dict) else {}
        print(
            json.dumps(
                {
                    "ok": True,
                    "accessToken": access_token,
                    "refreshToken": refresh_token,
                    "premiumExpiresAt": data.get("premiumExpiresAt"),
                    "packageName": (data.get("subscriptionPackage") or {}).get("packageName"),
                    "relogged": relogged,
                }
            )
        )
    except Exception as e:  # noqa: BLE001 - selalu laporkan sebagai JSON, jangan traceback mentah
        print(json.dumps({"ok": False, "error": f"{type(e).__name__}: {e}"}))


if __name__ == "__main__":
    main()
