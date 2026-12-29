"""
Build verified Wikimedia/Wikipedia player image manifest keyed strictly by player_id.

Sources:
- Cricsheet register (people.csv) for exact player_id -> key_cricinfo (ESPNCricinfo ID)
- Wikidata SPARQL (property P2697) for authoritative cricketer -> English Wikipedia article
  and Wikimedia Commons image (P18)
- English Wikipedia & Wikimedia Commons APIs for thumbnail URLs, creator attribution,
  and reuse-safe license verification.

Safety & licensing rules:
- Never invents URLs, photographers, licenses, or attribution details.
- Never assigns the same photo to two different player_ids (marks duplicates 'ambiguous').
- Keeps duplicate display_name records (e.g., Harmeet Singh: 0bf15e52, 2a72fd4f) separate.
  Only assigns an image if independently verified by distinct source IDs; otherwise 'needs_review'.
- Rejects non-free / fair-use / missing-license files.
- Preserves existing 'verified' entries when re-run.
- Respects Wikimedia API limits with polite User-Agent, batching, and delays.
"""
import csv
import html
import io
import json
import re
import subprocess
import time
import urllib.parse
import urllib.request
from collections import Counter
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

ROOT = Path(__file__).resolve().parent.parent
PLAYER_MASTER_CSV = ROOT / "data" / "cleaned" / "player_master.csv"
PLAYER_MATCH_ALIASES_CSV = ROOT / "data" / "cleaned" / "player_match_aliases.csv"
PLAYER_ALIASES_CSV = ROOT / "data" / "cleaned" / "player_aliases.csv"
VERIFIED_NAMES_JSON = ROOT / "data" / "verified_player_names.json"
OUTPUT_JSON = ROOT / "frontend" / "src" / "data" / "playerImages.json"

USER_AGENT = "IPLAnalyticsWarRoom/2.0 (https://ipl-analytics-webapp-2026.web.app; contact: wikimedia-manifest@ipl-analytics.local)"
WIKIDATA_SPARQL_URL = "https://query.wikidata.org/sparql"
COMMONS_API_URL = "https://commons.wikimedia.org/w/api.php"
ENWIKI_API_URL = "https://en.wikipedia.org/w/api.php"
CRICSHEET_PEOPLE_URL = "https://cricsheet.org/register/people.csv"

FREE_LICENSE_RE = re.compile(
    r"(^cc[- ]?(by|zero|0)|creative commons|public domain|^pd\b|^pd-|^cc0|^godl|government open data license|^ogl|^gpl|^lgpl|^bsd|^mit|^fal|free art)",
    re.IGNORECASE,
)
BLOCKED_LICENSE_RE = re.compile(
    r"(non[- ]?free|fair use|all rights reserved|copyrighted.*permission|unknown)",
    re.IGNORECASE,
)
HTML_TAG_RE = re.compile(r"<[^>]+>")


def strip_html(value: Optional[str]) -> str:
    if not value:
        return ""
    text = html.unescape(HTML_TAG_RE.sub("", str(value)))
    return re.sub(r"\s+", " ", text).strip()


def http_get_json(url: str, timeout: int = 25, retries: int = 2) -> Optional[Dict[str, Any]]:
    for attempt in range(retries + 1):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except Exception as exc:
            if attempt < retries:
                time.sleep(1.5 * (attempt + 1))
                continue
            print(f"  [WARN] GET failed ({exc.__class__.__name__}): {url[:110]}...")
            return None
    return None


def fetch_cricsheet_cricinfo_map(player_ids: Set[str]) -> Dict[str, str]:
    """Fetch Cricsheet people.csv into memory via curl.exe and map player_id -> key_cricinfo."""
    print("Fetching Cricsheet register (people.csv) in memory for exact ESPNCricinfo ID mapping...")
    try:
        proc = subprocess.run(
            ["curl.exe", "-sL", "--max-time", "30", "-H", f"User-Agent: {USER_AGENT}", CRICSHEET_PEOPLE_URL],
            capture_output=True,
            check=True,
        )
        raw = proc.stdout.decode("utf-8", errors="ignore")
    except Exception as exc:
        print(f"  [WARN] Could not fetch Cricsheet people.csv ({exc}). Falling back to Python urllib.")
        try:
            req = urllib.request.Request(CRICSHEET_PEOPLE_URL, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, timeout=30) as resp:
                raw = resp.read().decode("utf-8", errors="ignore")
        except Exception as exc2:
            print(f"  [ERROR] Unable to fetch people.csv: {exc2}")
            return {}

    mapping: Dict[str, str] = {}
    reader = csv.DictReader(io.StringIO(raw))
    for row in reader:
        pid = (row.get("identifier") or "").strip()
        cricinfo = (row.get("key_cricinfo") or "").strip()
        if pid in player_ids and cricinfo:
            mapping[pid] = cricinfo
    print(f"  Matched {len(mapping)} / {len(player_ids)} player_ids to ESPNCricinfo IDs.")
    return mapping


def query_wikidata_batch(cricinfo_ids: List[str]) -> Dict[str, Dict[str, str]]:
    """Query Wikidata SPARQL for a batch of ESPNCricinfo IDs (wdt:P2697)."""
    values = " ".join(f'"{cid}"' for cid in cricinfo_ids)
    sparql = f"""
SELECT ?cid ?item ?label ?article ?image WHERE {{
  VALUES ?cid {{ {values} }}
  ?item wdt:P2697 ?cid .
  OPTIONAL {{ ?item wdt:P18 ?image . }}
  OPTIONAL {{
    ?article schema:about ?item ;
             schema:isPartOf <https://en.wikipedia.org/> .
  }}
  SERVICE wikibase:label {{ bd:serviceParam wikibase:language "en". }}
}}
"""
    url = f"{WIKIDATA_SPARQL_URL}?format=json&query={urllib.parse.quote(sparql)}"
    data = http_get_json(url, timeout=35, retries=2)
    if not data:
        return {}

    out: Dict[str, Dict[str, str]] = {}
    for row in data.get("results", {}).get("bindings", []):
        cid = row.get("cid", {}).get("value", "").strip()
        if not cid:
            continue
        existing = out.get(cid, {})
        img_url = row.get("image", {}).get("value", "")
        article_url = row.get("article", {}).get("value", "")
        label = row.get("itemLabel", {}).get("value", "")
        # Prefer entries that have both article and image
        if cid not in out or (img_url and not existing.get("image")):
            out[cid] = {
                "item": row.get("item", {}).get("value", ""),
                "label": label or existing.get("label", ""),
                "article": article_url or existing.get("article", ""),
                "image": img_url or existing.get("image", ""),
            }
    return out


def commons_filename_from_url(image_url: str) -> Optional[str]:
    if not image_url:
        return None
    if "/Special:FilePath/" in image_url:
        raw = image_url.split("/Special:FilePath/", 1)[1].split("?", 1)[0]
        return "File:" + urllib.parse.unquote(raw).replace("_", " ")
    if "/wiki/File:" in image_url:
        raw = image_url.split("/wiki/File:", 1)[1].split("#", 1)[0]
        return "File:" + urllib.parse.unquote(raw).replace("_", " ")
    return None


def fetch_commons_imageinfo_batch(file_titles: List[str]) -> Dict[str, Dict[str, Any]]:
    """Fetch verified thumbnails, creator attribution, and licenses from Wikimedia Commons API."""
    titles_param = "|".join(file_titles)
    params = urllib.parse.urlencode({
        "action": "query",
        "format": "json",
        "titles": titles_param,
        "prop": "imageinfo",
        "iiprop": "url|extmetadata|mime|size",
        "iiurlwidth": "400",
    })
    url = f"{COMMONS_API_URL}?{params}"
    data = http_get_json(url, timeout=30, retries=2)
    if not data:
        return {}

    norm_map = {n["from"]: n["to"] for n in data.get("query", {}).get("normalized", [])}
    pages = data.get("query", {}).get("pages", {})
    results: Dict[str, Dict[str, Any]] = {}

    for page in pages.values():
        title = page.get("title", "")
        if page.get("missing") is not None:
            continue
        ii_list = page.get("imageinfo") or []
        if not ii_list:
            continue
        ii = ii_list[0]
        mime = (ii.get("mime") or "").lower()
        if mime not in ("image/jpeg", "image/png", "image/webp"):
            continue

        ext = ii.get("extmetadata") or {}
        license_short = strip_html(ext.get("LicenseShortName", {}).get("value"))
        license_url = strip_html(ext.get("LicenseUrl", {}).get("value"))
        usage_terms = strip_html(ext.get("UsageTerms", {}).get("value"))
        photographer = strip_html(ext.get("Artist", {}).get("value"))
        credit = strip_html(ext.get("Credit", {}).get("value"))
        attribution_text = strip_html(ext.get("Attribution", {}).get("value"))
        non_free = strip_html(ext.get("NonFree", {}).get("value")).lower()

        if non_free in ("true", "1", "yes"):
            continue
        lic_check = f"{license_short} {usage_terms}".strip()
        if not lic_check or BLOCKED_LICENSE_RE.search(lic_check):
            continue
        if not FREE_LICENSE_RE.search(lic_check):
            continue

        thumb_url = ii.get("thumburl") or ii.get("url")
        desc_url = ii.get("descriptionurl")
        if not thumb_url or not desc_url:
            continue

        # Skip tiny icons / placeholder images
        w = ii.get("width") or 0
        h = ii.get("height") or 0
        if w < 120 or h < 120:
            continue

        creator = photographer or credit or "Wikimedia Commons contributor"
        lic_label = license_short or usage_terms
        attr = attribution_text or f"{creator}, {lic_label}, via Wikimedia Commons"

        results[title] = {
            "image_url": thumb_url,
            "source_file_url": desc_url,
            "photographer": creator,
            "license": lic_label,
            "license_url": license_url or "",
            "attribution": attr,
        }

    # Map normalized original request titles too
    for orig, norm in norm_map.items():
        if norm in results and orig not in results:
            results[orig] = results[norm]
    return results


def fetch_enwiki_pageimages_batch(titles: List[str]) -> Dict[str, str]:
    """Batch fetch free page_image filenames from English Wikipedia."""
    params = urllib.parse.urlencode({
        "action": "query",
        "format": "json",
        "titles": "|".join(titles),
        "prop": "pageimages",
        "piprop": "name",
        "pilicense": "free",
    })
    data = http_get_json(f"{ENWIKI_API_URL}?{params}", timeout=25, retries=2)
    if not data:
        return {}
    norm_map = {n["from"]: n["to"] for n in data.get("query", {}).get("normalized", [])}
    out: Dict[str, str] = {}
    for page in data.get("query", {}).get("pages", {}).values():
        t = page.get("title")
        pi_name = page.get("pageimage")
        if t and pi_name:
            out[t] = f"File:{pi_name.replace('_', ' ')}"
    for orig, norm in norm_map.items():
        if norm in out and orig not in out:
            out[orig] = out[norm]
    return out


def main():
    print("Loading player registry and alias CSVs...")
    with open(PLAYER_MASTER_CSV, "r", encoding="utf-8-sig") as f:
        master_rows = list(csv.DictReader(f))

    verified_names: Dict[str, Dict[str, Any]] = {}
    if VERIFIED_NAMES_JSON.exists():
        with open(VERIFIED_NAMES_JSON, "r", encoding="utf-8") as f:
            verified_names = json.load(f)

    # Read aliases just to verify we account for all identity mappings without merging
    alias_count = 0
    if PLAYER_MATCH_ALIASES_CSV.exists():
        with open(PLAYER_MATCH_ALIASES_CSV, "r", encoding="utf-8-sig") as f:
            alias_count = sum(1 for _ in csv.DictReader(f))
    if PLAYER_ALIASES_CSV.exists():
        with open(PLAYER_ALIASES_CSV, "r", encoding="utf-8-sig") as f:
            _ = sum(1 for _ in csv.DictReader(f))
    print(f"  Loaded {len(master_rows)} master players ({alias_count:,} match aliases).")

    # Load existing manifest to preserve already verified mappings
    existing_manifest: Dict[str, Dict[str, Any]] = {}
    if OUTPUT_JSON.exists():
        with open(OUTPUT_JSON, "r", encoding="utf-8") as f:
            existing_manifest = json.load(f)
        print(f"  Preserving {sum(1 for v in existing_manifest.values() if v.get('verification_status') == 'verified')} existing verified entries.")

    # Detect duplicate display_name / full_name records
    display_counts = Counter(r["display_name"].strip() for r in master_rows)
    ambiguous_pids: Set[str] = {
        r["player_id"].strip()
        for r in master_rows
        if display_counts[r["display_name"].strip()] > 1
    }

    all_pids = {r["player_id"].strip() for r in master_rows}
    cricinfo_map = fetch_cricsheet_cricinfo_map(all_pids)

    # Batch query Wikidata by ESPNCricinfo ID (P2697)
    to_query_cids = sorted({
        cricinfo_map[r["player_id"].strip()]
        for r in master_rows
        if r["player_id"].strip() in cricinfo_map
        and existing_manifest.get(r["player_id"].strip(), {}).get("verification_status") != "verified"
    })
    print(f"Querying Wikidata SPARQL for {len(to_query_cids)} ESPNCricinfo IDs...")
    wikidata_by_cid: Dict[str, Dict[str, str]] = {}
    batch_size = 80
    for i in range(0, len(to_query_cids), batch_size):
        batch = to_query_cids[i : i + batch_size]
        res = query_wikidata_batch(batch)
        wikidata_by_cid.update(res)
        print(f"  Batch {i // batch_size + 1}/{(len(to_query_cids) + batch_size - 1) // batch_size}: resolved {len(res)}/{len(batch)} items")
        time.sleep(0.4)

    # Gather candidate Commons File: titles per player_id (pass 1: Wikidata P18)
    pid_to_candidate: Dict[str, Tuple[str, str]] = {}  # pid -> (file_title, wikipedia_url)
    need_enwiki: List[Tuple[str, str, str]] = []  # (pid, title, article_url)
    for r in master_rows:
        pid = r["player_id"].strip()
        if existing_manifest.get(pid, {}).get("verification_status") == "verified":
            continue
        cid = cricinfo_map.get(pid)
        if not cid:
            continue
        wd = wikidata_by_cid.get(cid)
        if not wd:
            continue
        article = wd.get("article") or ""
        fname = commons_filename_from_url(wd.get("image") or "")
        if fname:
            pid_to_candidate[pid] = (fname, article)
        elif article and "/wiki/" in article:
            t = urllib.parse.unquote(article.split("/wiki/", 1)[1]).replace("_", " ")
            need_enwiki.append((pid, t, article))

    print(f"Found {len(pid_to_candidate)} Wikidata P18 Commons image candidates.")

    # Pass 2: For exact-matched English Wikipedia articles missing P18, check free pageimages
    if need_enwiki:
        print(f"Checking English Wikipedia free pageimages for {len(need_enwiki)} articles...")
        en_titles = sorted({t for (_, t, _) in need_enwiki})
        pi_by_title: Dict[str, str] = {}
        for i in range(0, len(en_titles), 40):
            batch = en_titles[i : i + 40]
            res = fetch_enwiki_pageimages_batch(batch)
            pi_by_title.update(res)
            time.sleep(0.3)
        for pid, t, article in need_enwiki:
            if t in pi_by_title:
                pid_to_candidate[pid] = (pi_by_title[t], article)
        print(f"  Total image candidates after Wikipedia pageimages: {len(pid_to_candidate)}")

    # Batch fetch Commons imageinfo metadata (license, creator, thumb URL)
    unique_titles = sorted({t for (t, _) in pid_to_candidate.values()})
    print(f"Fetching Wikimedia Commons metadata & license info for {len(unique_titles)} files...")
    commons_meta: Dict[str, Dict[str, Any]] = {}
    c_batch_size = 40
    for i in range(0, len(unique_titles), c_batch_size):
        batch = unique_titles[i : i + c_batch_size]
        res = fetch_commons_imageinfo_batch(batch)
        commons_meta.update(res)
        print(f"  Commons batch {i // c_batch_size + 1}/{(len(unique_titles) + c_batch_size - 1) // c_batch_size}: verified {len(res)}/{len(batch)} free files")
        time.sleep(0.35)

    # Check if two distinct ambiguous players (like Harmeet Singh) mapped to distinct Commons files
    final_manifest: Dict[str, Dict[str, Any]] = {}
    used_source_urls: Dict[str, str] = {}

    # Seed used URLs from preserved verified entries
    for pid, entry in existing_manifest.items():
        if entry.get("verification_status") == "verified" and entry.get("source_file_url"):
            used_source_urls[entry["source_file_url"]] = pid

    for r in master_rows:
        pid = r["player_id"].strip()
        dname = r["display_name"].strip()
        fname_meta = verified_names.get(pid, {})
        full_name = fname_meta.get("full_name") or dname

        # Preserve existing verified mapping
        if existing_manifest.get(pid, {}).get("verification_status") == "verified":
            final_manifest[pid] = existing_manifest[pid]
            continue

        cid = cricinfo_map.get(pid)
        wd = wikidata_by_cid.get(cid) if cid else None
        wiki_url = (wd or {}).get("article") or ""

        cand = pid_to_candidate.get(pid)
        if not cand:
            status = "needs_review" if pid in ambiguous_pids else "unavailable"
            final_manifest[pid] = {
                "player_id": pid,
                "full_name": full_name,
                "display_name": dname,
                "image_url": None,
                "wikipedia_url": wiki_url or None,
                "source_file_url": None,
                "photographer": None,
                "license": None,
                "license_url": None,
                "attribution": None,
                "verification_status": status,
            }
            continue

        file_title, article = cand
        meta = commons_meta.get(file_title)
        if not meta:
            status = "needs_review" if pid in ambiguous_pids else "unavailable"
            final_manifest[pid] = {
                "player_id": pid,
                "full_name": full_name,
                "display_name": dname,
                "image_url": None,
                "wikipedia_url": article or None,
                "source_file_url": None,
                "photographer": None,
                "license": None,
                "license_url": None,
                "attribution": None,
                "verification_status": status,
            }
            continue

        # Enforce zero duplicate photo assignments across distinct player_ids
        src_url = meta["source_file_url"]
        if src_url in used_source_urls and used_source_urls[src_url] != pid:
            final_manifest[pid] = {
                "player_id": pid,
                "full_name": full_name,
                "display_name": dname,
                "image_url": None,
                "wikipedia_url": article or None,
                "source_file_url": None,
                "photographer": None,
                "license": None,
                "license_url": None,
                "attribution": None,
                "verification_status": "ambiguous",
            }
            continue

        # For duplicate display_name records (Harmeet Singh), require independent verified cricinfo ID
        if pid in ambiguous_pids and not cid:
            final_manifest[pid] = {
                "player_id": pid,
                "full_name": full_name,
                "display_name": dname,
                "image_url": None,
                "wikipedia_url": article or None,
                "source_file_url": None,
                "photographer": None,
                "license": None,
                "license_url": None,
                "attribution": None,
                "verification_status": "needs_review",
            }
            continue

        used_source_urls[src_url] = pid
        final_manifest[pid] = {
            "player_id": pid,
            "full_name": full_name,
            "display_name": dname,
            "image_url": meta["image_url"],
            "wikipedia_url": article or None,
            "source_file_url": src_url,
            "photographer": meta["photographer"],
            "license": meta["license"],
            "license_url": meta["license_url"] or None,
            "attribution": meta["attribution"],
            "verification_status": "verified",
        }

    # Check if either Harmeet Singh got mapped — verify they do NOT share a photo!
    if "0bf15e52" in final_manifest and "2a72fd4f" in final_manifest:
        h1 = final_manifest["0bf15e52"]
        h2 = final_manifest["2a72fd4f"]
        print(f"  Harmeet Singh check: 0bf15e52={h1['verification_status']} ({h1.get('source_file_url')}), 2a72fd4f={h2['verification_status']} ({h2.get('source_file_url')})")

    OUTPUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    with open(OUTPUT_JSON, "w", encoding="utf-8") as f:
        json.dump(final_manifest, f, indent=2, ensure_ascii=False)

    status_counts = Counter(v["verification_status"] for v in final_manifest.values())
    print("\n=== Player Image Manifest Summary ===")
    print(f"Output: {OUTPUT_JSON}")
    print(f"Total players: {len(final_manifest)}")
    for k, v in sorted(status_counts.items()):
        print(f"  {k}: {v}")


if __name__ == "__main__":
    main()
