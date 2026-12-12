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

Mode "downloader-status" -- app bertipe "link" yang URL-nya
premiumportal.id/downloader/{service} (Creative-Fabrica, Pngtree, Slidesdocs,
Envato-Elements, IconScout, Magnific, Vecteezy). Halaman ini punya Server Action
getDownloaderServiceAction, checkDownloaderLimitAction, dan
getDownloaderHistoryAction (ditemukan dari chunk /downloader/{service}).
Bukan cookie/kredensial: pengguna mengirim tautan aset, provider memproses.
Input : {"mode":"downloader-status","accessToken":str,"type":str,
         "page":int?,"limit":int?}
Output: {"ok":true,"service":{...},"quota":{used,limit,available},
         "history":[{requestUrl,status,method,downloadUrl,createdAt}],
         "pagination":{...}}
      | {"ok":false,"error":str}

Mode "downloader-submit" -- kirim 1 permintaan unduh lewat Server Action
submitDownloaderAction({requestUrl, service}); hasilnya muncul di riwayat
(status "processing" -> "Done by Admin"/"Done by System").
Input : {"mode":"downloader-submit","accessToken":str,"type":str,"requestUrl":str}
Output: {"ok":true,"message":str} | {"ok":false,"error":str}

Mode "similarity-status" / "similarity-submit" / "similarity-progress" --
Turnitin / Similarity Checker di ppe.premiumportal.id/dashboard/similarity-checker
(fitur dari ekstensi Premium Portal Extended 1.0.1, dan tujuan redirect
dari premiumportal.id/turnitin). Menggunakan Server Action Next.js pada
ppe.premiumportal.id dengan cookie accessToken yang sama:
- getSimilarityPointsAction() -> {point}
- listSimilarityHistoryAction({page, limit}) -> {data, pagination}
- createSimilarityAction(FormData) -> {id, historyId} (multipart $K1)
- getSimilarityProgressAction(id) -> {status, proses, plagiarismPercentage, fileDocument}
"""
import sys
import json
import re
import base64
import os
import random
import tempfile
import time
import uuid
from urllib.parse import parse_qs, quote, urlparse

from curl_cffi import requests
BASE = "https://premiumportal.id"
PPE_BASE = "https://ppe.premiumportal.id"
PPE_API = "https://api-ppe.premiumportal.id/api"
PPE_CDN = "https://cdn-ppe.premiumportal.id/be"
PP_CDN = "https://cdn.premiumportal.id/be"
UA_IMPERSONATE = "chrome120"

_ACTION_CACHE_PATH = os.path.join(tempfile.gettempdir(), "cv_portal_actions.json")
_RETRY_STATUSES = {429, 500, 502, 503, 504}


def _load_action_cache() -> dict[str, dict[str, str]]:
    try:
        with open(_ACTION_CACHE_PATH, "r", encoding="utf-8") as f:
            data = json.load(f)
            return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _save_action_cache(updates: dict[str, dict[str, str]]) -> None:
    if not updates:
        return
    try:
        data = _load_action_cache()
        data.update(updates)
        fd, tmp = tempfile.mkstemp(prefix="cv_act_", suffix=".json", dir=tempfile.gettempdir())
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                json.dump(data, f)
            os.replace(tmp, _ACTION_CACHE_PATH)
        except Exception:
            try:
                os.unlink(tmp)
            except OSError:
                pass
    except Exception:
        pass


def _request_with_retry(session: "requests.Session", method: str, url: str, retries: int = 2, **kwargs):
    last_exc: Exception | None = None
    seen_429 = False
    for attempt in range(retries + 1):
        try:
            r = getattr(session, method)(url, **kwargs)
            if r.status_code == 429:
                if seen_429 or attempt == retries:
                    return r
                seen_429 = True
                retry_after = (getattr(r, "headers", None) or {}).get("retry-after")
                delay = float(retry_after) if retry_after and str(retry_after).isdigit() else 3.5 + random.uniform(0.0, 1.5)
                time.sleep(min(delay, 15.0))
                continue
            if r.status_code not in _RETRY_STATUSES or attempt == retries:
                return r
            time.sleep(0.8 + random.uniform(0.0, 0.7))
        except Exception as e:  # noqa: BLE001
            last_exc = e
            if attempt == retries:
                raise
            time.sleep(0.7 + random.uniform(0.0, 0.7))
    raise last_exc  # pragma: no cover


def find_actions_on(
    session: "requests.Session",
    base_url: str,
    path: str,
    action_names: list[str],
    force_refresh: bool = False,
) -> tuple[dict[str, str], "requests.Response"]:
    r = _request_with_retry(session, "get", f"{base_url}{path}", timeout=20)
    chunk_paths = list(dict.fromkeys(re.findall(r"/_next/static/chunks/[A-Za-z0-9._~-]+\.js", r.text)))
    chunk_set = set(chunk_paths)
    wanted = set(action_names)
    found: dict[str, str] = {}
    if not wanted:
        return found, r

    if not force_refresh:
        cache = _load_action_cache()
        for name in wanted:
            entry = cache.get(f"{base_url}|{path}|{name}")
            if isinstance(entry, dict) and entry.get("chunk") in chunk_set and entry.get("hash"):
                found[name] = entry["hash"]
        if wanted.issubset(found.keys()):
            return found, r

    pattern = re.compile(
        r'\("([a-f0-9]{30,50})"[^()]*,"(' + "|".join(re.escape(n) for n in action_names) + r')"\)'
    )
    for m in pattern.finditer(r.text):
        found[m.group(2)] = m.group(1)
    if wanted.issubset(found.keys()):
        return found, r

    cache_updates: dict[str, dict[str, str]] = {}
    # Chunk khusus halaman biasanya berada di bagian akhir HTML; scan terbalik lebih cepat.
    for chunk in reversed(chunk_paths):
        cr = _request_with_retry(session, "get", f"{base_url}{chunk}", timeout=20)
        if cr.status_code >= 400:
            continue
        for m in pattern.finditer(cr.text):
            name, h = m.group(2), m.group(1)
            found[name] = h
            cache_updates[f"{base_url}|{path}|{name}"] = {"chunk": chunk, "hash": h}
        if wanted.issubset(found.keys()):
            break
    _save_action_cache(cache_updates)
    return found, r


def find_action(session: "requests.Session", path: str, action_name: str, force_refresh: bool = False) -> str | None:
    found, _ = find_actions_on(session, BASE, path, [action_name], force_refresh=force_refresh)
    return found.get(action_name)


def call_action_on(session, base_url, referer_path, action_name_hash, args, timeout=25):
    headers = {
        "accept": "text/x-component",
        "content-type": "text/plain;charset=UTF-8",
        "next-action": action_name_hash,
        "referer": f"{base_url}{referer_path}",
        "origin": base_url,
    }
    return _request_with_retry(
        session,
        "post",
        f"{base_url}{referer_path}",
        headers=headers,
        data=json.dumps(args),
        timeout=timeout,
    )

def call_action(session, referer_path, action_name_hash, args):
    return call_action_on(session, BASE, referer_path, action_name_hash, args)


def _is_stale_action_response(r) -> bool:
    if r.status_code == 404:
        return True
    txt = r.text.lower()
    return "was not found" in txt and ("action" in txt or "server" in txt)


def _call_named_action(session, base_url: str, path: str, action_name: str, args, timeout=25):
    actions, page_res = find_actions_on(session, base_url, path, [action_name])
    action_hash = actions.get(action_name)
    if not action_hash:
        return None, page_res, None
    r = call_action_on(session, base_url, path, action_hash, args, timeout=timeout)
    if _is_stale_action_response(r):
        actions, page_res = find_actions_on(session, base_url, path, [action_name], force_refresh=True)
        action_hash = actions.get(action_name)
        if not action_hash:
            return None, page_res, None
        r = call_action_on(session, base_url, path, action_hash, args, timeout=timeout)
    return action_hash, page_res, r

def _file_part(boundary: str, part_name: str, file_name: str, content_type: str, raw: bytes) -> bytes:
    safe_name = file_name.replace('"', "").replace("\r", "").replace("\n", "") or "document"
    return (
        (
            f'--{boundary}\r\n'
            f'Content-Disposition: form-data; name="{part_name}"; filename="{safe_name}"\r\n'
            f"Content-Type: {content_type}\r\n\r\n"
        ).encode("utf-8")
        + raw
        + b"\r\n"
    )
def _build_multipart_action(fields: list[tuple[str, str]], file_field: tuple[str, str, str, bytes] | None = None) -> tuple[bytes, str]:
    """Bangun multipart/form-data ala Next.js encodeReply: field 1_* lebih dulu, "0" paling akhir."""
    boundary = f"----WebKitFormBoundary{uuid.uuid4().hex[:16]}"
    chunks: list[bytes] = []
    if file_field is not None:
        chunks.append(_file_part(boundary, *file_field))
    for k, v in fields:
        chunks.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode("utf-8"))
    # Next.js decodeReplyFromBusboy membaca root argumen "0" setelah part 1_* tersedia.
    chunks.append(f'--{boundary}\r\nContent-Disposition: form-data; name="0"\r\n\r\n["$K1"]\r\n--{boundary}--\r\n'.encode("utf-8"))
    return b"".join(chunks), f"multipart/form-data; boundary={boundary}"
def _build_multipart_rest(fields: list[tuple[str, str]], files: list[tuple[str, str, str, bytes]] | None = None) -> tuple[bytes, str]:
    """multipart/form-data biasa untuk REST /v1/*: field dulu, lalu tiap file di part "files" (sama seperti browser)."""
    boundary = f"----WebKitFormBoundary{uuid.uuid4().hex[:16]}"
    chunks = [f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode("utf-8") for k, v in fields]
    chunks += [_file_part(boundary, "files", n, ct, raw) for n, ct, raw in (files or [])]
    chunks.append(f"--{boundary}--\r\n".encode("utf-8"))
    return b"".join(chunks), f"multipart/form-data; boundary={boundary}"


def call_form_action_on(
    session,
    base_url: str,
    referer_path: str,
    action_name_hash: str,
    fields: list[tuple[str, str]],
    file_field: tuple[str, str, str, bytes] | None = None,
    timeout=90,
):
    body, content_type = _build_multipart_action(fields, file_field)
    headers = {
        "accept": "text/x-component",
        "content-type": content_type,
        "next-action": action_name_hash,
        "referer": f"{base_url}{referer_path}",
        "origin": base_url,
    }
    return session.post(f"{base_url}{referer_path}", headers=headers, data=body, timeout=timeout)


def _resolve_flight_refs(node, refs: dict[str, str]):
    if isinstance(node, str) and node.startswith("$") and node[1:] in refs:
        return refs[node[1:]]
    if isinstance(node, list):
        return [_resolve_flight_refs(x, refs) for x in node]
    if isinstance(node, dict):
        return {k: _resolve_flight_refs(v, refs) for k, v in node.items()}
    return node


def extract_data_line(body: str) -> dict | None:
    """RSC flight payload: dukung inline JSON dan chunk teks <id>:T<hex>,<bytes>."""
    raw = body.encode("utf-8")
    refs: dict[str, str] = {}
    pos = 0
    n = len(raw)
    t_hdr = re.compile(rb"([0-9a-fA-F]{1,4}):T([0-9a-fA-F]+),")
    j_hdr = re.compile(rb"([0-9a-fA-F]{1,4}):")
    while pos < n:
        while pos < n and raw[pos : pos + 1] in (b"\r", b"\n"):
            pos += 1
        if pos >= n:
            break
        tm = t_hdr.match(raw, pos)
        if tm:
            cid = tm.group(1).decode("ascii")
            clen = int(tm.group(2), 16)
            start = tm.end()
            end = min(n, start + clen)
            refs[cid] = raw[start:end].decode("utf-8", errors="replace")
            pos = end
            continue
        nl = raw.find(b"\n", pos)
        line = raw[pos:] if nl == -1 else raw[pos:nl]
        pos = n if nl == -1 else nl + 1
        jm = j_hdr.match(line)
        if jm and line[jm.end() : jm.end() + 1] == b"{" and b'"success"' in line:
            try:
                return _resolve_flight_refs(json.loads(line[jm.end() :].decode("utf-8")), refs)
            except (json.JSONDecodeError, UnicodeDecodeError):
                continue
    return None


def get_packages(session) -> dict:
    """Panggil getUserPackages di halaman dashboard; mengembalikan dict parsed."""
    pkg_hash, page_res, r = _call_named_action(session, BASE, "/dashboard", "getUserPackages", [])
    if not pkg_hash or r is None:
        if page_res.status_code >= 400:
            return {"success": False, "transient": True, "errors": f"dashboard HTTP {page_res.status_code}"}
        return {"success": False, "transient": True, "errors": "getUserPackages action not found (site markup changed?)"}
    hdrs = getattr(r, "headers", None) or {}
    set_cookie = str(hdrs.get("set-cookie") or "")
    if _is_auth_redirect(r) or "session_expired=true" in set_cookie or "accessToken=;" in set_cookie:
        return {"success": False, "expired": True, "errors": "session expired"}
    if r.status_code == 429 or r.status_code >= 500:
        return {"success": False, "transient": True, "errors": f"dashboard HTTP {r.status_code}"}
    parsed = extract_data_line(r.text)
    if parsed is None:
        if _is_auth_redirect(page_res) or "x-action-revalidated" in hdrs:
            return {"success": False, "expired": True, "errors": "session expired"}
        return {"success": False, "transient": True, "errors": f"unexpected response (status {r.status_code})"}
    if not parsed.get("success"):
        return {**parsed, "expired": True}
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


def _call_downloader_action(session, path: str, action_name: str, args, timeout: int = 30):
    """Panggil Server Action halaman /downloader/{service}; hash digali ulang saat basi."""
    r = None
    for force in (False, True):
        actions, page_res = find_actions_on(session, BASE, path, [action_name], force_refresh=force)
        action_hash = actions.get(action_name)
        if not action_hash:
            if page_res.status_code >= 400:
                return {"success": False, "errors": f"downloader page HTTP {page_res.status_code}"}
            return {"success": False, "errors": f"{action_name} not found (site markup changed?)"}
        r = call_action_on(session, BASE, path, action_hash, args, timeout=timeout)
        if not _is_stale_action_response(r):
            parsed = extract_data_line(r.text)
            if parsed is None:
                return {"success": False, "errors": f"unexpected response (status {r.status_code})"}
            return parsed
    return {"success": False, "errors": f"unexpected response (status {r.status_code if r is not None else 0})"}


def get_downloader_service(session, service_name: str) -> dict:
    """getDownloaderServiceAction(name) -> {data:{data:{_id,name,url,image,status,limit}}}."""
    path = "/downloader/" + quote(service_name, safe="")
    return _call_downloader_action(session, path, "getDownloaderServiceAction", [service_name])


def do_login(session, email, password) -> dict:
    login_hash, page_res, r = _call_named_action(
        session,
        BASE,
        "/auth/login",
        "loginAction",
        [{"email": email, "password": password}, {"publicIp": "0.0.0.0"}],
    )
    if not login_hash or r is None:
        if page_res.status_code == 429:
            return {"ok": False, "rateLimited": True, "error": "login page HTTP 429"}
        if page_res.status_code >= 400:
            return {"ok": False, "error": f"login page HTTP {page_res.status_code}"}
        return {"ok": False, "error": "loginAction hash not found (login markup changed?)"}

    parsed = extract_data_line(r.text)
    if parsed and parsed.get("success"):
        data = parsed.get("data") if isinstance(parsed.get("data"), dict) else {}
        token = data.get("accessToken")
        if token:
            return {"ok": True, "accessToken": token, "refreshToken": data.get("refreshToken")}

    m = re.search(r'"accessToken":"(.*?)"', r.text)
    m2 = re.search(r'"refreshToken":"(.*?)"', r.text)
    if m:
        return {"ok": True, "accessToken": m.group(1), "refreshToken": m2.group(1) if m2 else None}

    if r.status_code == 429:
        return {"ok": False, "rateLimited": True, "error": "login HTTP 429"}
    if r.status_code >= 500:
        return {"ok": False, "error": f"login HTTP {r.status_code}"}
    msg = "Wrong email or password, or the account is blocked."
    if parsed:
        data = parsed.get("data") if isinstance(parsed.get("data"), dict) else {}
        cand = parsed.get("errors") or data.get("message") or data.get("errors") or parsed.get("message")
        if isinstance(cand, str) and cand and not cand.startswith("$"):
            msg = cand
    else:
        err_m = re.search(r'"(?:errors|message)":"(.*?)"', r.text)
        if err_m and not err_m.group(1).startswith("$"):
            msg = err_m.group(1)
    return {"ok": False, "error": msg}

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

def run_downloader_status(req: dict):
    access_token = req.get("accessToken")
    service_name = req.get("type")
    if not access_token or not service_name:
        print(json.dumps({"ok": False, "error": "accessToken and type are required"}))
        return
    page = int(req.get("page") or 1)
    limit = int(req.get("limit") or 10)
    session = requests.Session(impersonate=UA_IMPERSONATE)
    session.cookies.set("accessToken", access_token, domain="premiumportal.id")
    path = "/downloader/" + quote(service_name, safe="")
    try:
        svc_res = get_downloader_service(session, service_name)
        if not svc_res.get("success"):
            print(json.dumps({"ok": False, "error": svc_res.get("errors") or "failed to load downloader service"}))
            return
        svc = ((svc_res.get("data") or {}).get("data")) or {}
        service_id = svc.get("_id")
        if not service_id:
            print(json.dumps({"ok": False, "error": "downloader service not found"}))
            return
        quota = {"used": 0, "limit": svc.get("limit"), "available": True}
        limit_res = _call_downloader_action(session, path, "checkDownloaderLimitAction", [service_id])
        if limit_res.get("success"):
            q = ((limit_res.get("data") or {}).get("data")) or {}
            quota = {
                "used": int(q.get("used") or 0),
                "limit": q.get("limit"),
                "available": bool(q.get("serviceAvailable", True)),
            }
        hist_res = _call_downloader_action(
            session, path, "getDownloaderHistoryAction", [service_name, page, limit]
        )
        rows: list[dict] = []
        pagination = {"page": page, "limit": limit, "total": 0, "totalPages": 1}
        history_error = None
        if hist_res.get("success"):
            hdata = hist_res.get("data") or {}
            for row in hdata.get("data") or []:
                if not isinstance(row, dict):
                    continue
                rows.append(
                    {
                        "id": row.get("_id"),
                        "requestUrl": row.get("requestUrl"),
                        "status": row.get("status"),
                        "method": row.get("method"),
                        "downloadUrl": row.get("urlDownload"),
                        "createdAt": row.get("createdAt"),
                    }
                )
            pg = hdata.get("pagination") or {}
            pagination = {
                "page": int(pg.get("page") or page),
                "limit": int(pg.get("limit") or limit),
                "total": int(pg.get("total") or len(rows)),
                "totalPages": int(pg.get("totalPage") or 1),
            }
        else:
            history_error = hist_res.get("errors") or "failed to load download history"
    except Exception as e:  # noqa: BLE001
        print(json.dumps({"ok": False, "error": f"{type(e).__name__}: {e}"}))
        return
    print(
        json.dumps(
            {
                "ok": True,
                "service": {
                    "id": service_id,
                    "name": svc.get("name") or service_name,
                    "url": svc.get("url"),
                    "image": svc.get("image"),
                    "status": svc.get("status"),
                    "dailyLimit": svc.get("limit"),
                },
                "quota": quota,
                "history": rows,
                "pagination": pagination,
                "historyError": history_error,
            }
        )
    )


def run_downloader_submit(req: dict):
    """Antre permintaan unduh: submitDownloaderAction({requestUrl, service}) -- hasil
    muncul di riwayat (status "processing" -> "Done by Admin"/"Done by System")."""
    access_token = req.get("accessToken")
    service_name = req.get("type")
    request_url = (req.get("requestUrl") or "").strip()
    if not access_token or not service_name:
        print(json.dumps({"ok": False, "error": "accessToken and type are required"}))
        return
    if not request_url:
        print(json.dumps({"ok": False, "error": "requestUrl is required"}))
        return
    session = requests.Session(impersonate=UA_IMPERSONATE)
    session.cookies.set("accessToken", access_token, domain="premiumportal.id")
    path = "/downloader/" + quote(service_name, safe="")
    try:
        svc_res = get_downloader_service(session, service_name)
        if not svc_res.get("success"):
            print(json.dumps({"ok": False, "error": svc_res.get("errors") or "downloader service not found"}))
            return
        svc = ((svc_res.get("data") or {}).get("data")) or {}
        service_id = svc.get("_id")
        if not service_id:
            print(json.dumps({"ok": False, "error": "downloader service not found"}))
            return
        if str(svc.get("status") or "").lower() == "maintenance":
            print(json.dumps({"ok": False, "error": "This downloader service is under maintenance."}))
            return
        payload = {"requestUrl": request_url, "service": service_id}
        fmt = req.get("format")
        if service_name.strip().lower() == "iconscout" and fmt:
            payload["type"] = fmt
        res = _call_downloader_action(session, path, "submitDownloaderAction", [payload])
        if not res.get("success"):
            data = res.get("data") if isinstance(res.get("data"), dict) else {}
            err = res.get("errors") or data.get("errors") or "download request rejected"
            print(json.dumps({"ok": False, "error": err}))
            return
        data = res.get("data") if isinstance(res.get("data"), dict) else {}
        message = res.get("message") or data.get("message") or "Download request submitted"
    except Exception as e:  # noqa: BLE001
        print(json.dumps({"ok": False, "error": f"{type(e).__name__}: {e}"}))
        return
    print(json.dumps({"ok": True, "message": message}))


def _resolve_cdn_url(doc: str | None, cdn_base: str = PPE_CDN) -> str | None:
    if not doc:
        return None
    if doc.startswith("http://") or doc.startswith("https://"):
        return doc
    return f"{cdn_base}/{doc.lstrip('/')}"


def _is_non_subs(page_res) -> bool:
    hdrs = getattr(page_res, "headers", None) or {}
    loc = str(hdrs.get("location") or "") + " " + str(hdrs.get("x-action-redirect") or "")
    return "/non-subs" in str(page_res.url) or "/non-subs" in loc


def _is_auth_redirect(page_res) -> bool:
    hdrs = getattr(page_res, "headers", None) or {}
    loc = str(hdrs.get("location") or "") + " " + str(hdrs.get("x-action-redirect") or "")
    return "/auth/login" in str(page_res.url) or "/auth/login" in loc or page_res.status_code in (401, 403)

def _ppe_error(r, parsed: dict | None, fallback: str) -> str:
    if _is_auth_redirect(r):
        return f"status 401: session expired or unauthorized on {PPE_BASE}"
    if parsed is None:
        for line in r.text.split("\n"):
            idx = line.find(":E{")
            if idx != -1 and idx <= 4:
                try:
                    err_obj = json.loads(line[idx + 2 :])
                    if isinstance(err_obj, dict) and err_obj.get("message"):
                        return str(err_obj["message"])
                except json.JSONDecodeError:
                    pass
        return f"unexpected response (status {r.status_code})"
    data = parsed.get("data")
    if isinstance(data, dict):
        msg = data.get("message") or data.get("errors")
        if isinstance(msg, str) and msg:
            if data.get("status") in (401, 403) or "unauthorized" in msg.lower():
                return f"status 401: {msg}"
            return msg
    err = parsed.get("errors")
    if isinstance(err, str) and err:
        return err
    return fallback


def _normalize_similarity_item(row: dict, cdn_base: str = PPE_CDN) -> dict:
    doc = row.get("fileDocument") or row.get("finalDocument")
    return {
        "id": row.get("id") or row.get("_id"),
        "historyId": row.get("historyId"),
        "fileName": row.get("fileName") or row.get("documentName") or "document",
        "plagiarismPercentage": row.get("plagiarismPercentage") or 0,
        "status": row.get("status") or "processing",
        "createdAt": row.get("createdAt"),
        "downloadUrl": _resolve_cdn_url(doc, cdn_base),
        "rawPath": doc,
    }


def _ppe_session(access_token: str) -> "requests.Session":
    session = requests.Session(impersonate=UA_IMPERSONATE)
    session.cookies.set("accessToken", access_token, domain=".premiumportal.id")
    return session


def _doc_content_type(file_name: str) -> str:
    ext = os.path.splitext(file_name)[1].lower()
    return {
        ".pdf": "application/pdf",
        ".doc": "application/msword",
        ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        ".ppt": "application/vnd.ms-powerpoint",
        ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    }.get(ext, "application/octet-stream")


def _turnitinsai_status(session: "requests.Session", page: int, limit: int) -> dict:
    path = "/turnitinsai"
    actions, page_res = find_actions_on(
        session,
        BASE,
        path,
        ["isTurnitinAIActive", "getTurnitinsAIUserQuota", "getTurnitinsAIDocuments"],
    )
    if _is_auth_redirect(page_res):
        return {"ok": False, "error": "status 401: session expired"}
    quota_hash = actions.get("getTurnitinsAIUserQuota")
    docs_hash = actions.get("getTurnitinsAIDocuments")
    if not quota_hash or not docs_hash:
        return {"ok": False, "error": "This account has no active PPE subscription and /turnitinsai actions were not found"}
    r_q = call_action_on(session, BASE, path, quota_hash, [])
    p_q = extract_data_line(r_q.text)
    if not p_q or not p_q.get("success"):
        return {"ok": False, "error": _ppe_error(r_q, p_q, "failed to load Turnitins.ai quota")}
    r_d = call_action_on(session, BASE, path, docs_hash, [page, limit])
    p_d = extract_data_line(r_d.text)
    if not p_d or not p_d.get("success"):
        return {"ok": False, "error": _ppe_error(r_d, p_d, "failed to load Turnitins.ai documents")}
    points = (p_q.get("data") or {}).get("data")
    docs_payload = p_d.get("data") or {}
    raw_items = docs_payload.get("data") or []
    pagination = docs_payload.get("pagination") or {}
    return {
        "ok": True,
        "engine": "turnitinsai",
        "points": int(points) if points is not None else 0,
        "items": [_normalize_similarity_item(r, PP_CDN) for r in raw_items if isinstance(r, dict)],
        "pagination": {
            "page": int(pagination.get("page") or page),
            "limit": int(pagination.get("limit") or limit),
            "total": int(pagination.get("total") or len(raw_items)),
            "totalPages": int(pagination.get("totalPage") or pagination.get("totalPages") or 1),
        },
    }


def _turnitinsai_submit(
    session: "requests.Session",
    file_path: str,
    file_name: str,
    mode: str,
    include_quotes: bool,
    include_bib: bool,
    include_logo: bool,
) -> dict:
    path = "/turnitinsai"
    actions, page_res = find_actions_on(session, BASE, path, ["submitTurnitinsAI"])
    if _is_auth_redirect(page_res):
        return {"ok": False, "error": "status 401: session expired"}
    sub_hash = actions.get("submitTurnitinsAI")
    if not sub_hash:
        return {"ok": False, "error": "submitTurnitinsAI not found (site markup changed?)"}
    with open(file_path, "rb") as f:
        raw = f.read()
    r = call_form_action_on(
        session,
        BASE,
        path,
        sub_hash,
        [
            ("1_includeQuotes", "1" if include_quotes else "0"),
            # Nama field di backend memang typo "includeBilbiograpy".
            ("1_includeBilbiograpy", "1" if include_bib else "0"),
            ("1_includeLogo", "1" if include_logo else "0"),
            ("1_mode", mode),
        ],
        ("1_submittedDocument", file_name, _doc_content_type(file_name), raw),
    )
    parsed = extract_data_line(r.text)
    if not parsed or not parsed.get("success"):
        return {"ok": False, "error": _ppe_error(r, parsed, "failed to submit document to Turnitins.ai")}
    data = ((parsed.get("data") or {}).get("data")) or {}
    if not isinstance(data, dict):
        data = {}
    return {"ok": True, "engine": "turnitinsai", "id": data.get("_id") or data.get("id"), "historyId": None}

def run_similarity_status(req: dict):
    access_token = req.get("accessToken")
    if not access_token:
        print(json.dumps({"ok": False, "error": "accessToken is required"}))
        return
    page = max(1, int(req.get("page") or 1))
    limit = min(50, max(1, int(req.get("limit") or 7)))
    engine = req.get("engine")
    path = "/dashboard/similarity-checker"
    session = _ppe_session(access_token)
    try:
        if engine == "turnitinsai":
            print(json.dumps(_turnitinsai_status(session, page, limit)))
            return
        actions, page_res = find_actions_on(
            session,
            PPE_BASE,
            path,
            ["getSimilarityPointsAction", "listSimilarityHistoryAction"],
        )
        if _is_auth_redirect(page_res):
            print(json.dumps({"ok": False, "error": "status 401: session expired"}))
            return
        if _is_non_subs(page_res):
            print(json.dumps(_turnitinsai_status(session, page, limit)))
            return
        pts_hash = actions.get("getSimilarityPointsAction")
        hist_hash = actions.get("listSimilarityHistoryAction")
        if not pts_hash or not hist_hash:
            print(json.dumps({"ok": False, "error": "similarity actions not found (site markup changed?)"}))
            return
        r_pts = call_action_on(session, PPE_BASE, path, pts_hash, [])
        p_pts = extract_data_line(r_pts.text)
        if not p_pts or not p_pts.get("success"):
            print(json.dumps({"ok": False, "error": _ppe_error(r_pts, p_pts, "failed to load similarity points")}))
            return
        r_hist = call_action_on(session, PPE_BASE, path, hist_hash, [{"page": page, "limit": limit}])
        p_hist = extract_data_line(r_hist.text)
        if not p_hist or not p_hist.get("success"):
            print(json.dumps({"ok": False, "error": _ppe_error(r_hist, p_hist, "failed to load similarity history")}))
            return
        points = (((p_pts.get("data") or {}).get("data")) or {}).get("point")
        hist_payload = p_hist.get("data") or {}
        raw_items = hist_payload.get("data") or []
        pagination = hist_payload.get("pagination") or {}
        print(
            json.dumps(
                {
                    "ok": True,
                    "engine": "ppe",
                    "points": int(points) if points is not None else 0,
                    "items": [_normalize_similarity_item(r, PPE_CDN) for r in raw_items if isinstance(r, dict)],
                    "pagination": {
                        "page": int(pagination.get("page") or page),
                        "limit": int(pagination.get("limit") or limit),
                        "total": int(pagination.get("total") or len(raw_items)),
                        "totalPages": int(pagination.get("totalPages") or 1),
                    },
                }
            )
        )
    except Exception as e:  # noqa: BLE001
        print(json.dumps({"ok": False, "error": f"{type(e).__name__}: {e}"}))


def run_similarity_submit(req: dict):
    access_token = req.get("accessToken")
    file_path = req.get("filePath")
    file_name = req.get("fileName") or "document.pdf"
    mode = req.get("checkMode") if req.get("checkMode") in ("regular", "advanced") else "regular"
    include_quotes = bool(req.get("includeQuotes", True))
    include_bib = bool(req.get("includeBibliography", False))
    include_logo = bool(req.get("includeLogo", True))
    engine = req.get("engine")
    if not access_token or not file_path or not os.path.isfile(file_path):
        print(json.dumps({"ok": False, "error": "accessToken and valid filePath are required"}))
        return
    ext = os.path.splitext(file_name)[1].lower()
    path = "/dashboard/similarity-checker"
    session = _ppe_session(access_token)
    try:
        if engine == "turnitinsai" or ext in (".doc", ".ppt", ".pptx"):
            print(json.dumps(_turnitinsai_submit(session, file_path, file_name, mode, include_quotes, include_bib, include_logo)))
            return
        actions, page_res = find_actions_on(session, PPE_BASE, path, ["createSimilarityAction"])
        if _is_auth_redirect(page_res):
            print(json.dumps({"ok": False, "error": "status 401: session expired"}))
            return
        if _is_non_subs(page_res):
            print(json.dumps(_turnitinsai_submit(session, file_path, file_name, mode, include_quotes, include_bib, include_logo)))
            return
        create_hash = actions.get("createSimilarityAction")
        if not create_hash:
            print(json.dumps({"ok": False, "error": "createSimilarityAction not found (site markup changed?)"}))
            return
        with open(file_path, "rb") as f:
            raw = f.read()
        r = call_form_action_on(
            session,
            PPE_BASE,
            path,
            create_hash,
            [
                ("1_mode", mode),
                ("1_includeLogo", "true" if include_logo else "false"),
                ("1_includeQuotes", "true" if include_quotes else "false"),
                # Nama field di backend ppe memang typo "includeBilbiograpy".
                ("1_includeBilbiograpy", "true" if include_bib else "false"),
            ],
            ("1_file", file_name, _doc_content_type(file_name), raw),
        )
        parsed = extract_data_line(r.text)
        if not parsed or not parsed.get("success"):
            print(json.dumps({"ok": False, "error": _ppe_error(r, parsed, "failed to submit document")}))
            return
        data = ((parsed.get("data") or {}).get("data")) or {}
        print(json.dumps({"ok": True, "engine": "ppe", "id": data.get("id"), "historyId": data.get("historyId")}))
    except Exception as e:  # noqa: BLE001
        print(json.dumps({"ok": False, "error": f"{type(e).__name__}: {e}"}))

def run_similarity_progress(req: dict):
    access_token = req.get("accessToken")
    check_id = req.get("id")
    engine = req.get("engine")
    if not access_token or not check_id:
        print(json.dumps({"ok": False, "error": "accessToken and id are required"}))
        return
    path = "/dashboard/similarity-checker"
    session = _ppe_session(access_token)
    try:
        if engine == "turnitinsai":
            st = _turnitinsai_status(session, 1, 10)
            if not st.get("ok"):
                print(json.dumps(st))
                return
            match = next((it for it in st.get("items", []) if it.get("id") == check_id), None)
            if not match:
                print(json.dumps({"ok": True, "engine": "turnitinsai", "id": check_id, "status": "processing", "progress": 25, "plagiarismPercentage": 0, "downloadUrl": None}))
                return
            status = match.get("status") or "processing"
            prog = 100 if status == "reviewed" else (0 if status == "failed" else 50)
            print(json.dumps({
                "ok": True,
                "engine": "turnitinsai",
                "id": check_id,
                "status": status,
                "progress": prog,
                "plagiarismPercentage": match.get("plagiarismPercentage") or 0,
                "downloadUrl": match.get("downloadUrl"),
            }))
            return
        actions, page_res = find_actions_on(session, PPE_BASE, path, ["getSimilarityProgressAction"])
        if _is_auth_redirect(page_res):
            print(json.dumps({"ok": False, "error": "status 401: session expired"}))
            return
        if _is_non_subs(page_res):
            req["engine"] = "turnitinsai"
            run_similarity_progress(req)
            return
        prog_hash = actions.get("getSimilarityProgressAction")
        if not prog_hash:
            print(json.dumps({"ok": False, "error": "getSimilarityProgressAction not found"}))
            return
        r = call_action_on(session, PPE_BASE, path, prog_hash, [check_id])
        parsed = extract_data_line(r.text)
        if not parsed or not parsed.get("success"):
            print(json.dumps({"ok": False, "error": _ppe_error(r, parsed, "failed to load progress")}))
            return
        data = ((parsed.get("data") or {}).get("data")) or {}
        print(
            json.dumps(
                {
                    "ok": True,
                    "engine": "ppe",
                    "id": check_id,
                    "status": data.get("status") or "processing",
                    "progress": int(data.get("proses") or 0),
                    "plagiarismPercentage": data.get("plagiarismPercentage") or 0,
                    "downloadUrl": _resolve_cdn_url(data.get("fileDocument"), PPE_CDN),
                }
            )
        )
    except Exception as e:  # noqa: BLE001
        print(json.dumps({"ok": False, "error": f"{type(e).__name__}: {e}"}))

def run_similarity_all(req: dict):
    """Ambil SEMUA riwayat + URL CDN (PPE dan Turnitins.ai) lintas halaman untuk 1 akun."""
    access_token = req.get("accessToken")
    if not access_token:
        print(json.dumps({"ok": False, "error": "accessToken is required"}))
        return
    session = _ppe_session(access_token)
    items: list[dict] = []
    seen: set[tuple[str, str]] = set()
    ppe_points: int | None = None
    turnitinsai_points: int | None = None
    try:
        # 1. PPE (/dashboard/similarity-checker)
        ppe_path = "/dashboard/similarity-checker"
        acts, ppe_res = find_actions_on(
            session,
            PPE_BASE,
            ppe_path,
            ["getSimilarityPointsAction", "listSimilarityHistoryAction", "getSimilarityDetailAction"],
        )
        if _is_auth_redirect(ppe_res):
            print(json.dumps({"ok": False, "error": "status 401: session expired"}))
            return
        if not _is_non_subs(ppe_res):
            pts_h = acts.get("getSimilarityPointsAction")
            hist_h = acts.get("listSimilarityHistoryAction")
            det_h = acts.get("getSimilarityDetailAction")
            if pts_h:
                p_pts = extract_data_line(call_action_on(session, PPE_BASE, ppe_path, pts_h, []).text)
                if p_pts and p_pts.get("success"):
                    pt = (((p_pts.get("data") or {}).get("data")) or {}).get("point")
                    if pt is not None:
                        ppe_points = int(pt)
            if hist_h:
                page = 1
                total_pages = 1
                while page <= total_pages and page <= 20:
                    p_h = extract_data_line(
                        call_action_on(session, PPE_BASE, ppe_path, hist_h, [{"page": page, "limit": 50}]).text
                    )
                    if not p_h or not p_h.get("success"):
                        break
                    hp = p_h.get("data") or {}
                    total_pages = int((hp.get("pagination") or {}).get("totalPages") or 1)
                    for row in hp.get("data") or []:
                        if not isinstance(row, dict):
                            continue
                        norm = _normalize_similarity_item(row, PPE_CDN)
                        if norm["status"] == "reviewed" and not norm["downloadUrl"] and det_h and norm["id"]:
                            p_d = extract_data_line(call_action_on(session, PPE_BASE, ppe_path, det_h, [norm["id"]]).text)
                            det_rows = ((p_d or {}).get("data") or {}).get("data") or []
                            if isinstance(det_rows, list) and det_rows and isinstance(det_rows[0], dict):
                                fdoc = det_rows[0].get("finalDocument")
                                if fdoc:
                                    norm["rawPath"] = fdoc
                                    norm["downloadUrl"] = _resolve_cdn_url(fdoc, PPE_CDN)
                        key = ("ppe", str(norm.get("id") or ""))
                        if key not in seen:
                            seen.add(key)
                            items.append({"engine": "ppe", **norm})
                    page += 1

        # 2. Main portal (/turnitinsai)
        t_page = 1
        t_pages = 1
        while t_page <= t_pages and t_page <= 20:
            st = _turnitinsai_status(session, t_page, 50)
            if not st.get("ok"):
                if "status 401" in str(st.get("error") or ""):
                    print(json.dumps(st))
                    return
                break
            if turnitinsai_points is None:
                turnitinsai_points = int(st.get("points") or 0)
            t_pages = int((st.get("pagination") or {}).get("totalPages") or 1)
            for row in st.get("items") or []:
                key = ("turnitinsai", str(row.get("id") or ""))
                if key not in seen:
                    seen.add(key)
                    items.append({"engine": "turnitinsai", **row})
            t_page += 1

        print(json.dumps({"ok": True, "ppePoints": ppe_points, "turnitinsaiPoints": turnitinsai_points, "items": items}))
    except Exception as e:  # noqa: BLE001
        print(json.dumps({"ok": False, "error": f"{type(e).__name__}: {e}"}))


def _ppe_storage_list(session: "requests.Session", page: int = 1, limit: int = 50) -> dict:
    acts, page_res = find_actions_on(session, PPE_BASE, "/dashboard", ["listStorageAction"])
    if _is_auth_redirect(page_res):
        return {"ok": False, "error": "status 401: session expired"}
    if _is_non_subs(page_res):
        return {"ok": False, "error": "This account has no active PPE subscription"}
    h = acts.get("listStorageAction")
    if not h:
        return {"ok": False, "error": "listStorageAction not found (site markup changed?)"}
    r = call_action_on(session, PPE_BASE, "/dashboard", h, [{"page": str(page), "limit": str(limit)}])
    parsed = extract_data_line(r.text)
    if not parsed or not parsed.get("success"):
        return {"ok": False, "error": _ppe_error(r, parsed, "failed to load storage list")}
    payload = (parsed.get("data") or {}).get("data") or {}
    files = payload.get("files") or []
    return {
        "ok": True,
        "usage": {
            "currentBytes": int(payload.get("currentUsage") or 0),
            "limitBytes": int(payload.get("limitBytes") or 0),
        },
        "files": [
            {
                "id": f.get("id"),
                "name": f.get("name") or "file",
                "size": int(f.get("size") or 0),
                "mimeType": f.get("type") or "application/octet-stream",
                "url": f.get("url"),
                "downloadUrl": f.get("downloadUrl") or f.get("url"),
                "service": f.get("service") or "storage",
                "createdAt": f.get("createdAt"),
            }
            for f in files
            if isinstance(f, dict) and f.get("id")
        ],
    }


def _ppe_uploads_list(session: "requests.Session", limit: int = 60) -> dict:
    path = "/dashboard/presentation"
    acts, page_res = find_actions_on(session, PPE_BASE, path, ["listUploadsAction"])
    if _is_auth_redirect(page_res):
        return {"ok": False, "error": "status 401: session expired"}
    if _is_non_subs(page_res):
        return {"ok": True, "uploads": []}
    h = acts.get("listUploadsAction")
    if not h:
        return {"ok": True, "uploads": []}
    r = call_action_on(session, PPE_BASE, path, h, [{"limit": limit, "sortType": "desc"}])
    parsed = extract_data_line(r.text)
    if not parsed or not parsed.get("success"):
        return {"ok": False, "error": _ppe_error(r, parsed, "failed to load uploads")}
    rows = (parsed.get("data") or {}).get("data") or []
    return {
        "ok": True,
        "uploads": [
            {
                "id": u.get("id"),
                "name": u.get("originalName") or u.get("name") or "asset",
                "size": int(u.get("size") or 0),
                "mimeType": u.get("mimeType") or "application/octet-stream",
                "url": u.get("url"),
                "status": u.get("status"),
                "createdAt": u.get("createdAt"),
            }
            for u in rows
            if isinstance(u, dict) and u.get("id")
        ],
    }


def run_cdn_list(req: dict):
    access_token = req.get("accessToken")
    if not access_token:
        print(json.dumps({"ok": False, "error": "accessToken is required"}))
        return
    session = _ppe_session(access_token)
    try:
        st = _ppe_storage_list(session)
        if not st.get("ok"):
            print(json.dumps(st))
            return
        up = _ppe_uploads_list(session)
        print(
            json.dumps(
                {
                    "ok": True,
                    "usage": st["usage"],
                    "storageFiles": st["files"],
                    "uploads": up.get("uploads", []) if up.get("ok") else [],
                }
            )
        )
    except Exception as e:  # noqa: BLE001
        print(json.dumps({"ok": False, "error": f"{type(e).__name__}: {e}"}))


def _presign_put_headers(upload_url: str, raw_headers: dict | None) -> dict[str, str]:
    """Hapus header x-amz-* yang tidak ikut ditandatangani di X-Amz-SignedHeaders agar R2 tidak 403."""
    signed = {
        h.strip().lower()
        for h in parse_qs(urlparse(upload_url).query).get("X-Amz-SignedHeaders", [""])[0].split(";")
        if h.strip()
    }
    out: dict[str, str] = {}
    for k, v in (raw_headers or {}).items():
        lk = str(k).lower()
        if lk.startswith("x-amz-") and lk not in signed:
            continue
        out[str(k)] = str(v)
    return out

def run_cdn_upload(req: dict):
    access_token = req.get("accessToken")
    file_path = req.get("filePath")
    file_name = req.get("fileName") or "asset.png"
    mime_type = req.get("mimeType") or "application/octet-stream"
    if not access_token or not file_path or not os.path.isfile(file_path):
        print(json.dumps({"ok": False, "error": "accessToken and valid filePath are required"}))
        return
    path = "/dashboard/presentation"
    session = _ppe_session(access_token)
    try:
        acts, page_res = find_actions_on(session, PPE_BASE, path, ["presignUploadAction", "completeUploadAction"])
        if _is_auth_redirect(page_res):
            print(json.dumps({"ok": False, "error": "status 401: session expired"}))
            return
        if _is_non_subs(page_res):
            print(json.dumps({"ok": False, "error": "This account has no active PPE subscription"}))
            return
        pre_h = acts.get("presignUploadAction")
        comp_h = acts.get("completeUploadAction")
        if not pre_h or not comp_h:
            print(json.dumps({"ok": False, "error": "upload actions not found (site markup changed?)"}))
            return
        with open(file_path, "rb") as f:
            raw = f.read()
        r_pre = call_action_on(
            session,
            PPE_BASE,
            path,
            pre_h,
            [{"filename": file_name, "mimeType": mime_type, "size": len(raw)}],
        )
        p_pre = extract_data_line(r_pre.text)
        if not p_pre or not p_pre.get("success"):
            print(json.dumps({"ok": False, "error": _ppe_error(r_pre, p_pre, "failed to presign upload")}))
            return
        pre_data = ((p_pre.get("data") or {}).get("data")) or {}
        upload_url = pre_data.get("uploadUrl")
        method = pre_data.get("method") or "PUT"
        headers = _presign_put_headers(upload_url, pre_data.get("headers") or {})
        key = pre_data.get("key")
        public_id = (pre_data.get("upload") or {}).get("id")
        if not upload_url or not key or not public_id:
            print(json.dumps({"ok": False, "error": "incomplete presign response"}))
            return
        r_put = requests.request(method, upload_url, headers=headers, data=raw, timeout=180)
        if r_put.status_code < 200 or r_put.status_code >= 300:
            msg_m = re.search(r"<Message>([^<]+)</Message>", r_put.text or "")
            detail = f": {msg_m.group(1)}" if msg_m else ""
            print(json.dumps({"ok": False, "error": f"R2 storage upload failed (status {r_put.status_code}{detail})"}))
            return
        r_comp = call_action_on(session, PPE_BASE, path, comp_h, [{"publicId": public_id, "key": key}])
        p_comp = extract_data_line(r_comp.text)
        if not p_comp or not p_comp.get("success"):
            print(json.dumps({"ok": False, "error": _ppe_error(r_comp, p_comp, "failed to finalize upload")}))
            return
        u = ((p_comp.get("data") or {}).get("data")) or {}
        print(
            json.dumps(
                {
                    "ok": True,
                    "key": key,
                    "upload": {
                        "id": u.get("id") or public_id,
                        "name": u.get("originalName") or file_name,
                        "size": int(u.get("size") or len(raw)),
                        "mimeType": u.get("mimeType") or mime_type,
                        "url": u.get("url"),
                        "status": u.get("status") or "completed",
                        "createdAt": u.get("createdAt"),
                    },
                }
            )
        )
    except Exception as e:  # noqa: BLE001
        print(json.dumps({"ok": False, "error": f"{type(e).__name__}: {e}"}))


def _ppe_storage_files_all(session: "requests.Session", max_pages: int = 40) -> tuple[list[dict], str | None]:
    """Ambil semua record storage lintas halaman (dipakai untuk memetakan upload -> object R2)."""
    files: list[dict] = []
    for page in range(1, max_pages + 1):
        st = _ppe_storage_list(session, page=page, limit=50)
        if not st.get("ok"):
            return files, st.get("error") or "failed to load storage list"
        batch = st.get("files") or []
        files.extend(batch)
        if len(batch) < 50:
            break
    return files, None


def _delete_storage_file(session: "requests.Session", file_id: str) -> str | None:
    """Hapus record storage + object R2 lewat deleteStorageFileAction (bukan cuma baris DB)."""
    path = "/dashboard/setting"
    acts, page_res = find_actions_on(session, PPE_BASE, path, ["deleteStorageFileAction"])
    if _is_auth_redirect(page_res):
        return "status 401: session expired"
    if _is_non_subs(page_res):
        return "This account has no active PPE subscription"
    h = acts.get("deleteStorageFileAction")
    if not h:
        return "deleteStorageFileAction not found (site markup changed?)"
    r = call_action_on(session, PPE_BASE, path, h, [file_id])
    parsed = extract_data_line(r.text)
    if not parsed or not parsed.get("success"):
        return _ppe_error(r, parsed, "failed to delete CDN file")
    return None


def _delete_upload_row(session: "requests.Session", upload_id: str) -> str | None:
    """Hapus baris presentasi/upload saja (deleteUploadAction TIDAK menghapus object R2)."""
    path = "/dashboard/presentation"
    acts, page_res = find_actions_on(session, PPE_BASE, path, ["deleteUploadAction"])
    if _is_auth_redirect(page_res):
        return "status 401: session expired"
    if _is_non_subs(page_res):
        return "This account has no active PPE subscription"
    h = acts.get("deleteUploadAction")
    if not h:
        return "deleteUploadAction not found (site markup changed?)"
    r = call_action_on(session, PPE_BASE, path, h, [upload_id])
    parsed = extract_data_line(r.text)
    if not parsed or not parsed.get("success"):
        return _ppe_error(r, parsed, "failed to delete CDN upload")
    return None


def _storage_matches_upload(f: dict, upload_id: str, upload_url: str | None = None) -> bool:
    """True kalau record storage menunjuk object R2 yang sama dengan sebuah upload."""
    if upload_url:
        return str(f.get("url") or "") == upload_url
    # Tanpa URL pembanding, nama object R2 biasanya memakai id upload: .../<uploadId>.<ext>
    return f"/{upload_id}." in str(f.get("url") or "")


def _storage_id_for_upload(session: "requests.Session", upload_id: str) -> tuple[str | None, str | None]:
    """Cari id record storage yang mewakili object R2 milik sebuah upload."""
    upload_url: str | None = None
    up = _ppe_uploads_list(session, limit=200)
    if up.get("ok"):
        match = next((u for u in up.get("uploads", []) if u.get("id") == upload_id), None)
        if isinstance(match, dict):
            upload_url = match.get("url") or None
    files, err = _ppe_storage_files_all(session)
    if err:
        return None, err
    for f in files:
        if isinstance(f, dict) and f.get("id") and _storage_matches_upload(f, upload_id, upload_url):
            return str(f["id"]), None
    return None, None


def run_cdn_delete(req: dict):
    access_token = req.get("accessToken")
    file_id = req.get("id")
    source = req.get("source") or "storage"
    if not access_token or not file_id:
        print(json.dumps({"ok": False, "error": "accessToken and id are required"}))
        return
    session = _ppe_session(access_token)
    try:
        if source != "upload":
            err = _delete_storage_file(session, file_id)
            if err:
                print(json.dumps({"ok": False, "error": err}))
                return
            print(json.dumps({"ok": True, "storageDeleted": True}))
            return

        # Upload di halaman presentasi punya record terpisah di storage. Hapus
        # object R2 lewat deleteStorageFileAction dulu, baru bersihkan baris upload.
        storage_id, err = _storage_id_for_upload(session, file_id)
        if err:
            print(json.dumps({"ok": False, "error": err}))
            return
        if not storage_id:
            print(
                json.dumps(
                    {
                        "ok": False,
                        "error": "CDN object for this upload was not found in storage; refusing to remove the row only",
                    }
                )
            )
            return
        err = _delete_storage_file(session, storage_id)
        if err:
            print(json.dumps({"ok": False, "error": err}))
            return
        upload_err = _delete_upload_row(session, file_id)
        print(
            json.dumps(
                {
                    "ok": True,
                    "storageDeleted": True,
                    "uploadDeleted": upload_err is None,
                    **({"warning": upload_err} if upload_err else {}),
                }
            )
        )
    except Exception as e:  # noqa: BLE001
        print(json.dumps({"ok": False, "error": f"{type(e).__name__}: {e}"}))

# ---------- PPE Tools Workspace (ppe.premiumportal.id) ----------


def _ppe_action(access_token: str, path: str, action_name: str, args: list, fallback: str) -> tuple[dict | None, str | None]:
    session = _ppe_session(access_token)
    actions, page_res = find_actions_on(session, PPE_BASE, path, [action_name])
    if _is_auth_redirect(page_res):
        return None, f"status 401: session expired or unauthorized on {PPE_BASE}"
    if _is_non_subs(page_res):
        return None, "This account has no active PPE subscription"
    h = actions.get(action_name)
    if not h:
        return None, f"{action_name} not found (site markup changed?)"
    r = call_action_on(session, PPE_BASE, path, h, args)
    parsed = extract_data_line(r.text)
    if not parsed or not parsed.get("success"):
        return None, _ppe_error(r, parsed, fallback)
    return parsed.get("data") if isinstance(parsed.get("data"), dict) else {"data": parsed.get("data")}, None


def _ppe_form_action(
    access_token: str,
    path: str,
    action_name: str,
    fields: list[tuple[str, str]],
    fallback: str,
) -> tuple[dict | None, str | None]:
    session = _ppe_session(access_token)
    actions, page_res = find_actions_on(session, PPE_BASE, path, [action_name])
    if _is_auth_redirect(page_res):
        return None, f"status 401: session expired or unauthorized on {PPE_BASE}"
    if _is_non_subs(page_res):
        return None, "This account has no active PPE subscription"
    h = actions.get(action_name)
    if not h:
        return None, f"{action_name} not found (site markup changed?)"
    r = call_form_action_on(session, PPE_BASE, path, h, fields)
    parsed = extract_data_line(r.text)
    if not parsed or not parsed.get("success"):
        return None, _ppe_error(r, parsed, fallback)
    return parsed.get("data") if isinstance(parsed.get("data"), dict) else {"data": parsed.get("data")}, None


def _ppe_api_headers(access_token: str, json_ct: bool = True) -> dict[str, str]:
    h = {
        "Authorization": f"Bearer {access_token}",
        "Origin": PPE_BASE,
        "Referer": f"{PPE_BASE}/",
    }
    if json_ct:
        h["Content-Type"] = "application/json"
    return h


def _run_ppe_action_mode(req: dict, path: str, action_name: str, args_fn, transform_fn, fallback: str):
    access_token = req.get("accessToken")
    if not access_token:
        print(json.dumps({"ok": False, "error": "accessToken is required"}))
        return
    try:
        payload, err = _ppe_action(access_token, path, action_name, args_fn(req), fallback)
        if err:
            print(json.dumps({"ok": False, "error": err}))
            return
        out = transform_fn(payload or {})
        print(json.dumps({"ok": True, **out}))
    except Exception as e:  # noqa: BLE001
        print(json.dumps({"ok": False, "error": f"{type(e).__name__}: {e}"}))


def run_ppe_translate_text(req: dict):
    access_token = req.get("accessToken")
    text = (req.get("text") or "").strip()
    source_lang = (req.get("sourceLang") or "auto").strip()
    target_lang = (req.get("targetLang") or "en").strip()
    if not access_token or not text:
        print(json.dumps({"ok": False, "error": "accessToken and text are required"}))
        return
    try:
        session = _ppe_session(access_token)
        r = session.post(
            f"{PPE_API}/v1/translations/text",
            headers=_ppe_api_headers(access_token),
            json={"text": text, "sourceLang": source_lang, "targetLang": target_lang},
            timeout=60,
        )
        if r.status_code in (401, 403):
            print(json.dumps({"ok": False, "error": f"status {r.status_code}: session expired or unauthorized"}))
            return
        body = r.json() if r.text else {}
        if r.status_code >= 400:
            print(json.dumps({"ok": False, "error": body.get("message") or f"HTTP {r.status_code}"}))
            return
        print(json.dumps({"ok": True, "translation": body.get("data") or body}))
    except Exception as e:  # noqa: BLE001
        print(json.dumps({"ok": False, "error": f"{type(e).__name__}: {e}"}))


def run_ppe_grammar_submit(req: dict):
    access_token = req.get("accessToken")
    text = (req.get("text") or "").strip()
    model = (req.get("model") or "standard").strip()
    if not access_token or not text:
        print(json.dumps({"ok": False, "error": "accessToken and text are required"}))
        return
    try:
        payload, err = _ppe_form_action(
            access_token,
            "/dashboard/grammar-checker",
            "createGrammarAction",
            [("1_text", text), ("1_model", model)],
            "failed to submit grammar check",
        )
        if err:
            print(json.dumps({"ok": False, "error": err}))
            return
        data = (payload or {}).get("data") or payload or {}
        print(json.dumps({"ok": True, "jobId": data.get("jobId") or data.get("id")}))
    except Exception as e:  # noqa: BLE001
        print(json.dumps({"ok": False, "error": f"{type(e).__name__}: {e}"}))


def run_ppe_paraphrase_submit(req: dict):
    access_token = req.get("accessToken")
    text = (req.get("text") or "").strip()
    mode = (req.get("paraphraseMode") or "standar").strip()
    language = (req.get("language") or "id").strip()
    if not access_token or not text:
        print(json.dumps({"ok": False, "error": "accessToken and text are required"}))
        return
    try:
        payload, err = _ppe_form_action(
            access_token,
            "/dashboard/paraphrase",
            "createParaphraseAction",
            [("1_text", text), ("1_mode", mode), ("1_language", language)],
            "failed to submit paraphrase",
        )
        if err:
            print(json.dumps({"ok": False, "error": err}))
            return
        data = (payload or {}).get("data") or payload or {}
        print(
            json.dumps(
                {
                    "ok": True,
                    "jobId": data.get("jobId") or data.get("id"),
                    "cached": bool(data.get("cached")),
                    "result": data.get("result"),
                }
            )
        )
    except Exception as e:  # noqa: BLE001
        print(json.dumps({"ok": False, "error": f"{type(e).__name__}: {e}"}))


def _parse_chat_sse(raw_text: str) -> str:
    """Parse SSE / streaming lines from /v1/chat/conversations/{id}/messages into plain text."""
    chunks: list[str] = []
    for line in raw_text.splitlines():
        line = line.strip()
        if not line:
            continue
        if line.startswith("data:"):
            data_str = line[5:].strip()
            if data_str == "[DONE]":
                continue
            try:
                obj = json.loads(data_str)
            except json.JSONDecodeError:
                continue
            if isinstance(obj, dict):
                if isinstance(obj.get("content"), str):
                    chunks.append(obj["content"])
                elif isinstance(obj.get("delta"), str):
                    chunks.append(obj["delta"])
                elif isinstance(obj.get("text"), str):
                    chunks.append(obj["text"])
                elif isinstance(obj.get("choices"), list) and obj["choices"]:
                    delta = (obj["choices"][0] or {}).get("delta") or {}
                    if isinstance(delta.get("content"), str):
                        chunks.append(delta["content"])
    if chunks:
        return "".join(chunks)
    # Fallback: plain JSON response
    try:
        obj = json.loads(raw_text)
        if isinstance(obj, dict):
            data = obj.get("data") or obj
            if isinstance(data, dict) and isinstance(data.get("content"), str):
                return data["content"]
    except json.JSONDecodeError:
        pass
    return raw_text.strip()


def run_ppe_attachment(req: dict) -> None:
    """Ambil 1 lampiran CDN PPE lewat sesi portal (CDN menolak curl tanpa cookie)."""
    access_token = req.get("accessToken")
    url = (req.get("url") or "").strip()
    name = (req.get("name") or "").strip()
    if not access_token or not url.startswith("https://cdn-ppe.premiumportal.id/"):
        print(json.dumps({"ok": False, "error": "accessToken and a cdn-ppe URL are required"}))
        return
    try:
        session = _ppe_session(access_token)
        r = session.get(url, timeout=60)
        if r.status_code in (401, 403):
            print(json.dumps({"ok": False, "error": f"status {r.status_code}: session expired or unauthorized"}))
            return
        if r.status_code >= 400 or not r.content:
            print(json.dumps({"ok": False, "error": f"HTTP {r.status_code}: attachment not available"}))
            return
        print(
            json.dumps(
                {
                    "ok": True,
                    "fileName": name or url.rsplit("/", 1)[-1].split("?")[0] or "attachment",
                    "contentType": r.headers.get("content-type") or "application/octet-stream",
                    "data": base64.b64encode(r.content).decode("ascii"),
                }
            )
        )
    except Exception as e:  # noqa: BLE001
        print(json.dumps({"ok": False, "error": f"{type(e).__name__}: {e}"}))
def _collect_agent_files(evt, out: list[dict]) -> None:
    """Ambil lampiran hasil AI dari event stream.
    Bentuk live: event `ai-chat-file` menaruh metadata file langsung di root dan
    `base64` berisi URL CDN (bukan byte). Event tool sementara juga bertipe
    `generated_file`, tapi base64-nya byte mentah -- hanya URL https yang dipakai.
    """
    if isinstance(evt, list):
        for x in evt:
            _collect_agent_files(x, out)
        return
    if not isinstance(evt, dict):
        return
    url = evt.get("base64")
    if (
        evt.get("type") in ("ai-chat-file", "file", "generated_file")
        and isinstance(evt.get("filename"), str)
        and isinstance(url, str)
        and url.startswith("https://")
    ):
        out.append(
            {
                key: evt[key]
                for key in ("filename", "base64", "mimeType", "size", "downloadUrl")
                if key in evt
            }
        )
    if evt.get("type") in ("ai-chat-file", "file") and isinstance(evt.get("file"), dict):
        out.append(evt["file"])
    for v in evt.values():
        if isinstance(v, (dict, list)):
            _collect_agent_files(v, out)
_FLIGHT_LINE = re.compile(r"^([0-9a-f]{1,2}):(.*)$")
def _agent_line(raw_line: str) -> tuple[str, list[dict]]:
    """Parse satu baris stream AI (SSE `data:` atau RSC flight `0:"..."`)."""
    line = raw_line.strip()
    if not line:
        return "", []
    files: list[dict] = []
    payload = line[5:].strip() if line.startswith("data:") else None
    if payload is None:
        m = _FLIGHT_LINE.match(line)
        if not m:
            return "", []
        payload = m.group(2)
        if m.group(1) == "0":
            try:
                chunk = json.loads(payload)
            except json.JSONDecodeError:
                return "", []
            return (chunk, []) if isinstance(chunk, str) else ("", [])
    if payload == "[DONE]":
        return "", []
    try:
        obj = json.loads(payload)
    except json.JSONDecodeError:
        return "", []
    if not isinstance(obj, dict):
        return "", []
    text = ""
    for key in ("content", "delta", "text"):
        v = obj.get(key)
        if isinstance(v, str):
            text = v
            break
    else:
        choices = obj.get("choices")
        if isinstance(choices, list) and choices:
            delta = (choices[0] or {}).get("delta") or {}
            if isinstance(delta.get("content"), str):
                text = delta["content"]
    if obj.get("type") in ("ai-chat-file", "file"):
        _collect_agent_files(obj, files)
    return text, files
def _parse_agent_stream(raw_text: str) -> tuple[str, list[dict]]:
    """Parse balasan AI menjadi (teks, file).
    Dua bentuk dipakai portal: SSE (`data: {...}` untuk AI Chat) dan RSC flight
    (`0:"potongan teks"` untuk Research Assistant). Keduanya boleh membawa file.
    """
    text: list[str] = []
    files: list[dict] = []
    for line in raw_text.splitlines():
        chunk, chunk_files = _agent_line(line)
        if chunk:
            text.append(chunk)
        files.extend(chunk_files)
    if not text and not files:
        try:
            obj = json.loads(raw_text)
            data = obj.get("data") if isinstance(obj, dict) else None
            if isinstance(data, dict) and isinstance(data.get("content"), str):
                text.append(data["content"])
        except json.JSONDecodeError:
            pass
    return "".join(text), files
def run_ppe_chat_send(req: dict, stream_output: bool = False):
    access_token = req.get("accessToken")
    conv_id = (req.get("conversationId") or "").strip()
    content = (req.get("content") or "").strip()
    model = (req.get("model") or "auto").strip()
    web_search = bool(req.get("webSearch"))
    deep_research = bool(req.get("deepResearch"))
    thinking = bool(req.get("thinking"))
    kind = "citation-chat" if req.get("kind") == "research" else "chat"
    files = req.get("files") or []
    if not access_token or not conv_id or (not content and not files):
        print(json.dumps({"ok": False, "error": "accessToken, conversationId, and content or files are required"}))
        return
    try:
        session = _ppe_session(access_token)
        fields = [
            ("content", content),
            ("model", model),
            ("webSearch", "true" if web_search else "false"),
            ("deepResearch", "true" if deep_research else "false"),
            ("thinking", "true" if thinking else "false"),
        ]
        uploads = [
            (str(f.get("name") or "file"), str(f.get("mimeType") or "application/octet-stream"), base64.b64decode(f.get("base64") or ""))
            for f in files
            if isinstance(f, dict) and f.get("base64")
        ]
        body, ct = _build_multipart_rest(fields, uploads)
        headers = _ppe_api_headers(access_token, json_ct=False)
        headers["Content-Type"] = ct
        r = session.post(
            f"{PPE_API}/v1/{kind}/conversations/{conv_id}/messages",
            headers=headers,
            data=body,
            timeout=180,
            stream=stream_output,
        )
        if r.status_code in (401, 403):
            print(json.dumps({"ok": False, "error": f"status {r.status_code}: session expired or unauthorized"}))
            return
        if r.status_code >= 400:
            print(json.dumps({"ok": False, "error": f"HTTP {r.status_code}: {r.text[:300]}"}))
            return
        if stream_output:
            files: list[dict] = []
            for raw in r.iter_lines():
                if raw is None:
                    continue
                line = raw.decode("utf-8", "ignore") if isinstance(raw, bytes) else raw
                chunk, chunk_files = _agent_line(line)
                if chunk:
                    print(json.dumps({"delta": chunk}), flush=True)
                if chunk_files:
                    files.extend(chunk_files)
            print(json.dumps({"done": True, "files": files}), flush=True)
            return
        reply_text, reply_files = _parse_agent_stream(r.text)
        print(json.dumps({"ok": True, "reply": reply_text, "files": reply_files}))
    except Exception as e:  # noqa: BLE001
        print(json.dumps({"ok": False, "error": f"{type(e).__name__}: {e}"}))


_PPE_ACTION_DISPATCH = {
    "ppe-gateway-keys": (
        "/dashboard/ai-gateway",
        "listApiKeysAction",
        lambda r: [{"page": int(r.get("page") or 1), "limit": int(r.get("limit") or 20)}],
        lambda p: {"items": p.get("data") or [], "pagination": p.get("pagination")},
        "failed to list API keys",
    ),
    "ppe-gateway-create-key": (
        "/dashboard/ai-gateway",
        "createApiKeyAction",
        lambda r: [
            {
                "label": str(r.get("label") or "").strip(),
                **({"isUnlimit": True} if r.get("isUnlimit") else {"isUnlimit": False, "limitTime": str(r.get("limitTime") or "1 month")}),
            }
        ],
        lambda p: {"apiKey": p.get("data")},
        "failed to create API key",
    ),
    "ppe-gateway-delete-key": (
        "/dashboard/ai-gateway",
        "deleteApiKeyAction",
        lambda r: [str(r.get("publicId") or "")],
        lambda p: {"deleted": True},
        "failed to delete API key",
    ),
    "ppe-gateway-summary": (
        "/dashboard/ai-gateway",
        "getUsageSummaryAction",
        lambda r: [],
        lambda p: {"summary": p.get("data")},
        "failed to load usage summary",
    ),
    "ppe-gateway-logs": (
        "/dashboard/ai-gateway",
        "listRequestLogsAction",
        lambda r: [{"page": int(r.get("page") or 1), "limit": int(r.get("limit") or 20)}],
        lambda p: {"items": p.get("data") or [], "pagination": p.get("pagination")},
        "failed to load request logs",
    ),
    "ppe-translate-languages": (
        "/dashboard/file-translator",
        "getLanguageProvider",
        lambda r: [],
        lambda p: {"languages": p.get("data") or {}},
        "failed to load languages",
    ),
    "ppe-translate-history": (
        "/dashboard/file-translator",
        "getHistoryTanslationAction",
        lambda r: [{"page": int(r.get("page") or 1), "limit": int(r.get("limit") or 15)}],
        lambda p: {"items": p.get("data") or [], "pagination": p.get("pagination")},
        "failed to load translation history",
    ),
    "ppe-translate-delete": (
        "/dashboard/file-translator",
        "deleteHistoryTanslationAction",
        lambda r: [str(r.get("id") or "")],
        lambda p: {"deleted": True},
        "failed to delete translation history",
    ),
    "ppe-grammar-status": (
        "/dashboard/grammar-checker",
        "getGrammarStatusAction",
        lambda r: [str(r.get("jobId") or "")],
        lambda p: {"result": p.get("data")},
        "failed to get grammar status",
    ),
    "ppe-paraphrase-status": (
        "/dashboard/paraphrase",
        "getParaphraseStatusAction",
        lambda r: [str(r.get("jobId") or "")],
        lambda p: {"result": p.get("data")},
        "failed to get paraphrase status",
    ),
    "ppe-chat-history": (
        "/dashboard/chat",
        "listHistoryAction",
        lambda r: [{"page": int(r.get("page") or 1), "limit": int(r.get("limit") or 20), "toolType": "ai-chat"}],
        lambda p: {"items": p.get("data") or [], "pagination": p.get("pagination")},
        "failed to list chat history",
    ),
    "ppe-chat-create": (
        "/dashboard/chat",
        "createConversationAction",
        lambda r: [{"title": str(r.get("title") or "New Chat"), "model": str(r.get("model") or "auto")}],
        lambda p: {"conversation": p.get("data")},
        "failed to create conversation",
    ),
    "ppe-chat-messages": (
        "/dashboard/chat",
        "getMessagesAction",
        lambda r: [str(r.get("conversationId") or "")],
        lambda p: {"messages": p.get("data") or []},
        "failed to load messages",
    ),
    "ppe-chat-delete": (
        "/dashboard/chat",
        "deleteConversationAction",
        lambda r: [str(r.get("conversationId") or "")],
        lambda p: {"deleted": True},
        "failed to delete conversation",
    ),
    "ppe-citation-list": (
        "/dashboard/citation-chat",
        "listCitationConversationsAction",
        lambda r: [{"page": int(r.get("page") or 1), "limit": int(r.get("limit") or 20)}],
        lambda p: {"items": p.get("data") or []},
        "failed to list citation conversations",
    ),
    "ppe-citation-create": (
        "/dashboard/citation-chat",
        "createCitationConversationAction",
        lambda r: [{"title": str(r.get("title") or "Research Session")}],
        lambda p: {"conversation": p.get("data")},
        "failed to create citation conversation",
    ),
    "ppe-citation-messages": (
        "/dashboard/citation-chat",
        "getCitationMessagesAction",
        lambda r: [str(r.get("conversationId") or "")],
        lambda p: {"messages": p.get("data") or []},
        "failed to load citation messages",
    ),
    "ppe-citation-delete": (
        "/dashboard/citation-chat",
        "deleteCitationConversationAction",
        lambda r: [str(r.get("conversationId") or "")],
        lambda p: {"deleted": True},
        "failed to delete citation conversation",
    ),
    "ppe-presentation-list": (
        "/dashboard/presentation",
        "listPresentationProjectsAction",
        lambda r: [{"page": int(r.get("page") or 1), "limit": int(r.get("limit") or 20)}],
        lambda p: {"items": p.get("data") or [], "pagination": p.get("pagination")},
        "failed to list presentations",
    ),
    "ppe-presentation-limits": (
        "/dashboard/presentation",
        "getMyLimitsAction",
        lambda r: [],
        lambda p: {"limits": p.get("data")},
        "failed to load presentation limits",
    ),
    "ppe-presentation-create": (
        "/dashboard/presentation",
        "createBlankPresentationAction",
        lambda r: [{"title": str(r.get("title") or "Untitled Presentation")}],
        lambda p: {"project": p.get("data")},
        "failed to create presentation",
    ),
    "ppe-presentation-delete": (
        "/dashboard/presentation",
        "deletePresentationProjectAction",
        lambda r: [str(r.get("id") or "")],
        lambda p: {"deleted": True},
        "failed to delete presentation",
    ),
}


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
    if req.get("mode") == "downloader-status":
        run_downloader_status(req)
        return
    if req.get("mode") == "downloader-submit":
        run_downloader_submit(req)
        return
    if req.get("mode") == "similarity-status":
        run_similarity_status(req)
        return
    if req.get("mode") == "similarity-submit":
        run_similarity_submit(req)
        return
    if req.get("mode") == "similarity-progress":
        run_similarity_progress(req)
        return
    if req.get("mode") == "similarity-all":
        run_similarity_all(req)
        return
    if req.get("mode") == "cdn-list":
        run_cdn_list(req)
        return
    if req.get("mode") == "cdn-upload":
        run_cdn_upload(req)
        return
    if req.get("mode") == "cdn-delete":
        run_cdn_delete(req)
        return
    if req.get("mode") == "ppe-translate-text":
        run_ppe_translate_text(req)
        return
    if req.get("mode") == "ppe-grammar-submit":
        run_ppe_grammar_submit(req)
        return
    if req.get("mode") == "ppe-paraphrase-submit":
        run_ppe_paraphrase_submit(req)
        return
    if req.get("mode") == "ppe-chat-send":
        run_ppe_chat_send(req)
        return
    if req.get("mode") == "ppe-chat-send-stream":
        run_ppe_chat_send(req, stream_output=True)
        return
    if req.get("mode") == "ppe-attachment":
        run_ppe_attachment(req)
        return
    if req.get("mode") in _PPE_ACTION_DISPATCH:
        path, action_name, args_fn, transform_fn, fallback = _PPE_ACTION_DISPATCH[req["mode"]]
        _run_ppe_action_mode(req, path, action_name, args_fn, transform_fn, fallback)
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
                if not email or not password:
                    print(
                        json.dumps(
                            {
                                "ok": False,
                                "expired": bool(pkg.get("expired")),
                                "transient": bool(pkg.get("transient")),
                                "error": pkg.get("errors", "session check failed"),
                            }
                        )
                    )
                    return
                access_token = None  # token basi/invalid -> paksa login ulang di bawah

        if not access_token:
            if not email or not password:
                print(json.dumps({"ok": False, "expired": True, "error": "accessToken is empty and no email/password was given"}))
                return
            login_res = do_login(session, email, password)
            if not login_res.get("ok"):
                print(
                    json.dumps(
                        {
                            "ok": False,
                            "rateLimited": bool(login_res.get("rateLimited")),
                            "error": login_res.get("error", "login failed"),
                        }
                    )
                )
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
