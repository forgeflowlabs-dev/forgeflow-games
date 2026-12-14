import sys, json, os, urllib.request
sys.path.insert(0, 'pipeline')
import deploy_game as d
creds = d.load_supabase_creds()
ffg = ((d._read_api_config().get("providers", {}) or {}).get("supabase_forgeflow", {}) or {})
url = creds.get("VITE_SUPABASE_URL", "") or ffg.get("url", "")
key = os.environ.get("FFG_SERVICE_ROLE_KEY") or ffg.get("service_role_key", "")
req = urllib.request.Request(f"{url}/rest/v1/games?slug=eq.blocktooth&select=slug,status,game_url,updated_at", headers={"apikey": key, "Authorization": f"Bearer {key}"})
print(json.loads(urllib.request.urlopen(req, timeout=15).read()))
