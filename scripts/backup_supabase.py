#!/usr/bin/env python3
import gzip
import http.client
import json
import os
import random
import re
import sys
import time
import urllib.error
import urllib.request

# Table configurations: (supabase_table_name, local_json_filename, project_source)
# Note: 식비 계산 앱 테이블(meal_restaurants, meal_menus, meal_entries)은
# 다중 사용자 개인 데이터 및 엄격한 RLS로 보호되므로 공개 GitHub 저장소 자동 백업에서 제외합니다.
TABLES_TO_BACKUP = [
    ('terms', 'backup-terms.json', 'main'),
    ('history_timeline', 'backup-history.json', 'main'),
    ('genealogy_nodes', 'backup-genealogy_nodes.json', 'main'),
    ('genealogy_datasets', 'backup-genealogy_datasets.json', 'main'),
    ('hanja_dict', 'backup-hanja_dict.json', 'main'),
    ('reading_books', 'backup-reading_books.json', 'main'),
    ('reading_recommendations', 'backup-reading_recommendations.json', 'main')
]

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAGE_SIZE = 1000
REQUEST_TIMEOUT = 30
MAX_RETRIES = 5
RETRYABLE_HTTP_CODES = {408, 429, 500, 502, 503, 504}


def extract_credentials_from_js(js_rel_path, url_var_pattern, key_var_pattern):
    """Extracts Supabase URL and Key from a frontend JS file."""
    js_path = os.path.join(BASE_DIR, js_rel_path)
    if not os.path.exists(js_path):
        return None, None
    try:
        with open(js_path, 'r', encoding='utf-8') as f:
            content = f.read()
            url_match = re.search(rf"const\s+{url_var_pattern}\s*=\s*['\"]([^'\"]+)['\"]", content)
            key_match = re.search(rf"const\s+{key_var_pattern}\s*=\s*['\"]([^'\"]+)['\"]", content)
            if url_match and key_match:
                return url_match.group(1), key_match.group(1)
    except Exception as e:
        print(f"[-] Warning: Failed to parse {js_rel_path}: {e}", flush=True)
    return None, None


def get_supabase_credentials():
    """Extracts Supabase credentials dynamically from js/farm.js."""
    url, key = extract_credentials_from_js(os.path.join('js', 'farm.js'), 'supabaseUrl', 'supabaseKey')
    if url and key:
        return url, key

    # Fallback to environment variables
    url = os.environ.get('SUPABASE_URL')
    key = os.environ.get('SUPABASE_KEY')
    return url, key


def _read_response_bytes(stream, headers):
    """Reads response bytes and decompresses gzip payloads when needed."""
    raw = stream.read()
    content_encoding = (headers.get('Content-Encoding') or '').lower() if headers else ''
    if 'gzip' in content_encoding or raw.startswith(b'\x1f\x8b'):
        return gzip.decompress(raw)
    return raw


def _fetch_json_with_retry(url, headers, table_name):
    """Fetches JSON from Supabase PostgREST with timeout and exponential backoff retries."""
    request_headers = dict(headers)
    request_headers.setdefault('Accept-Encoding', 'gzip')

    for attempt in range(1, MAX_RETRIES + 1):
        req = urllib.request.Request(url, headers=request_headers)
        try:
            with urllib.request.urlopen(req, timeout=REQUEST_TIMEOUT) as response:
                raw = _read_response_bytes(response, response.headers)
                return json.loads(raw.decode('utf-8'))
        except urllib.error.HTTPError as e:
            try:
                error_body = _read_response_bytes(e, e.headers).decode('utf-8', errors='replace')
            except Exception:
                error_body = ''

            if e.code == 404:
                print(
                    f"[-] Warning: Table '{table_name}' does not exist on Supabase yet (404 Not Found). Skipping backup.",
                    flush=True
                )
                return None

            is_retryable = (
                e.code in RETRYABLE_HTTP_CODES
                or '57014' in error_body
                or 'statement timeout' in error_body.lower()
            )
            if is_retryable and attempt < MAX_RETRIES:
                delay = (2 ** attempt) + random.uniform(0, 1)
                print(
                    f"[!] Transient HTTP {e.code} on '{table_name}' (attempt {attempt}/{MAX_RETRIES}). "
                    f"Retrying in {delay:.1f}s...",
                    flush=True
                )
                time.sleep(delay)
                continue

            print(f"[-] HTTP Error {e.code}: {e.reason}", flush=True)
            print(f"[-] Response details: {error_body}", flush=True)
            sys.exit(1)
        except (urllib.error.URLError, TimeoutError, http.client.HTTPException, OSError, json.JSONDecodeError) as e:
            if attempt < MAX_RETRIES:
                delay = (2 ** attempt) + random.uniform(0, 1)
                print(
                    f"[!] Network/parse error on '{table_name}' (attempt {attempt}/{MAX_RETRIES}): {e}. "
                    f"Retrying in {delay:.1f}s...",
                    flush=True
                )
                time.sleep(delay)
                continue

            print(f"[-] Error fetching data: {e}", flush=True)
            sys.exit(1)

    return None


def fetch_table_data(supabase_url, supabase_key, table_name):
    """Fetches all rows from a Supabase table using keyset pagination for integer IDs."""
    print(f"[+] Fetching table '{table_name}' from Supabase...", flush=True)
    all_data = []
    page = 0
    use_keyset = None
    last_int_id = None
    headers = {
        'apikey': supabase_key,
        'Authorization': f'Bearer {supabase_key}',
        'Accept-Encoding': 'gzip'
    }

    # hanja_dict는 뜻이 채워진 핵심 데이터만 백업하여 GitHub 100MB 제한 방지
    filter_param = "&meaning=neq." if table_name == 'hanja_dict' else ""

    while True:
        if use_keyset:
            pagination_param = f"id=gt.{last_int_id}&limit={PAGE_SIZE}"
        else:
            pagination_param = f"limit={PAGE_SIZE}&offset={page * PAGE_SIZE}"

        url = f"{supabase_url}/rest/v1/{table_name}?select=*&order=id.asc{filter_param}&{pagination_param}"
        data = _fetch_json_with_retry(url, headers, table_name)
        if data is None:
            return None
        if not data:
            break

        all_data.extend(data)
        print(f"    Fetched {len(all_data)} rows so far...", flush=True)

        if len(data) < PAGE_SIZE:
            break

        last_row_id = data[-1].get('id')
        if use_keyset is None:
            use_keyset = isinstance(last_row_id, int) and not isinstance(last_row_id, bool)
        if use_keyset:
            last_int_id = last_row_id
        else:
            page += 1

    print(f"[+] Successfully fetched {len(all_data)} rows in total from '{table_name}'.", flush=True)
    return all_data


def backup_to_json(data, filename):
    """Atomically saves the raw JSON data to a backup file in the 'data' directory."""
    backup_file_path = os.path.join(BASE_DIR, 'data', filename)
    os.makedirs(os.path.dirname(backup_file_path), exist_ok=True)
    tmp_path = backup_file_path + '.tmp'

    with open(tmp_path, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    os.replace(tmp_path, backup_file_path)

    print(f"[+] Saved JSON backup to: {backup_file_path}", flush=True)


def main():
    main_url, main_key = get_supabase_credentials()

    if not main_url or not main_key:
        print("[-] Error: Main Supabase URL and Key could not be found.", flush=True)
        print("    Please run this script from the workspace directory containing 'farm.js',", flush=True)
        print("    or set the SUPABASE_URL and SUPABASE_KEY environment variables.", flush=True)
        sys.exit(1)

    print(f"[+] Using Main Supabase URL: {main_url}", flush=True)

    for table_name, filename, _source in TABLES_TO_BACKUP:
        # 1. Fetch data
        data = fetch_table_data(main_url, main_key, table_name)

        if not data:
            print(f"[-] Warning: No data fetched for '{table_name}'. Backup aborted.", flush=True)
            continue

        # 2. Backup to JSON
        backup_to_json(data, filename)

    print("[+] All done!", flush=True)


if __name__ == "__main__":
    main()
