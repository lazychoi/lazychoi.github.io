#!/usr/bin/env python3
import os
import sys
import re
import json
import urllib.request
import urllib.error

# Table configurations: (supabase_table_name, local_json_filename, project_source)
TABLES_TO_BACKUP = [
    ('terms', 'backup-terms.json', 'main'),
    ('history_timeline', 'backup-history.json', 'main'),
    ('genealogy_nodes', 'backup-genealogy_nodes.json', 'main'),
    ('genealogy_datasets', 'backup-genealogy_datasets.json', 'main'),
    ('hanja_dict', 'backup-hanja_dict.json', 'main'),
    ('reading_books', 'backup-reading_books.json', 'main'),
    ('reading_recommendations', 'backup-reading_recommendations.json', 'main'),
    ('meal_restaurants', 'backup-meal_restaurants.json', 'meals'),
    ('meal_menus', 'backup-meal_menus.json', 'meals'),
    ('meal_entries', 'backup-meal_entries.json', 'meals')
]

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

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
        print(f"[-] Warning: Failed to parse {js_rel_path}: {e}")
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

def get_meals_supabase_credentials():
    """Extracts HRM Supabase credentials dynamically from js/meals.js."""
    url, key = extract_credentials_from_js(os.path.join('js', 'meals.js'), 'SUPABASE_URL', 'SUPABASE_KEY')
    if url and key:
        return url, key

    url = os.environ.get('MEALS_SUPABASE_URL')
    key = os.environ.get('MEALS_SUPABASE_KEY')
    return url, key

def fetch_table_data(supabase_url, supabase_key, table_name):
    """Fetches all rows from a Supabase table using pagination to bypass the 1000-row limit."""
    print(f"[+] Fetching table '{table_name}' from Supabase...")
    all_data = []
    page = 0
    page_size = 1000
    keep_fetching = True
    
    while keep_fetching:
        # Build PostgREST paginated URL ordered by id (hanja_dict는 뜻이 채워진 핵심 데이터만 백업하여 GitHub 100MB 제한 방지)
        filter_param = "&meaning=neq." if table_name == 'hanja_dict' else ""
        url = f"{supabase_url}/rest/v1/{table_name}?select=*&order=id.asc{filter_param}&limit={page_size}&offset={page * page_size}"
        req = urllib.request.Request(
            url,
            headers={
                'apikey': supabase_key,
                'Authorization': f'Bearer {supabase_key}'
            }
        )
        
        try:
            with urllib.request.urlopen(req) as response:
                data = json.loads(response.read().decode('utf-8'))
                if not data:
                    keep_fetching = False
                else:
                    all_data.extend(data)
                    print(f"    Fetched {len(all_data)} rows so far...")
                    if len(data) < page_size:
                        keep_fetching = False
                    else:
                        page += 1
        except urllib.error.HTTPError as e:
            error_body = e.read().decode('utf-8')
            if e.code == 404:
                print(f"[-] Warning: Table '{table_name}' does not exist on Supabase yet (404 Not Found). Skipping backup.")
                return None
            print(f"[-] HTTP Error {e.code}: {e.reason}")
            print(f"[-] Response details: {error_body}")
            sys.exit(1)
        except Exception as e:
            print(f"[-] Error fetching data: {e}")
            sys.exit(1)
            
    print(f"[+] Successfully fetched {len(all_data)} rows in total from '{table_name}'.")
    return all_data

def backup_to_json(data, filename):
    """Saves the raw JSON data to a backup file in the 'data' directory."""
    backup_file_path = os.path.join(BASE_DIR, 'data', filename)
    os.makedirs(os.path.dirname(backup_file_path), exist_ok=True)
    
    with open(backup_file_path, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        
    print(f"[+] Saved JSON backup to: {backup_file_path}")

def main():
    main_url, main_key = get_supabase_credentials()
    meals_url, meals_key = get_meals_supabase_credentials()

    if not main_url or not main_key:
        print("[-] Error: Main Supabase URL and Key could not be found.")
        print("    Please run this script from the workspace directory containing 'farm.js',")
        print("    or set the SUPABASE_URL and SUPABASE_KEY environment variables.")
        sys.exit(1)

    print(f"[+] Using Main Supabase URL: {main_url}")
    if meals_url and meals_key:
        print(f"[+] Using Meals (hrm) Supabase URL: {meals_url}")
    else:
        print("[-] Warning: Meals Supabase credentials not found; skipping meal_* tables.")

    for table_name, filename, source in TABLES_TO_BACKUP:
        if source == 'meals':
            if not meals_url or not meals_key:
                continue
            target_url, target_key = meals_url, meals_key
        else:
            target_url, target_key = main_url, main_key

        # 1. Fetch data
        data = fetch_table_data(target_url, target_key, table_name)

        if not data:
            print(f"[-] Warning: No data fetched for '{table_name}'. Backup aborted.")
            continue

        # 2. Backup to JSON
        backup_to_json(data, filename)

    print("[+] All done!")

if __name__ == "__main__":
    main()
