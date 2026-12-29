#!/usr/bin/env python3
"""Crea el proyecto Supabase nuevo y aplica las migraciones automáticamente.
El token personal vive en el Secure Vault (custom.supabase); este script solo
usa el sustituto y nunca ve ni imprime el token, la contraseña de la BD ni
la clave secreta. La clave pública (anon/publishable) se escribe en
.env.local, que está fuera de Git.
"""
import glob, json, os, secrets, string, sys, time, urllib.request

sys.path.insert(0, "/opt/muse/skills/custom-connector-setup/bin")
from dynamic_credentials import add_surrogate_to_request, read_json_response

BASE = "https://api.supabase.com/v1"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise RuntimeError("redirect refused")

def call(method, path, body=None):
    req = urllib.request.Request(BASE + path, method=method)
    if body is not None:
        req.data = json.dumps(body).encode()
        req.add_header("Content-Type", "application/json")
    add_surrogate_to_request(req, "custom.supabase", allowed_hosts=["api.supabase.com"])
    with urllib.request.build_opener(NoRedirect()).open(req, timeout=120) as r:
        return read_json_response(r)

def main():
    orgs = call("GET", "/organizations")
    if not orgs:
        raise SystemExit("Sin organizaciones en la cuenta de Supabase")
    org = orgs[0]
    print("Organización:", org.get("name"), org.get("id"))
    projects = call("GET", "/projects")
    existing = [p for p in projects if p.get("name") == "app-loxicha"]
    if existing:
        project = existing[0]
        print("Proyecto ya existe:", project["id"], project.get("status"))
    else:
        alphabet = string.ascii_letters + string.digits
        db_pass = "".join(secrets.choice(alphabet) for _ in range(32))
        project = call("POST", "/projects", {
            "name": "app-loxicha",
            "organization_id": org["id"],
            "region": "us-east-1",
            "db_pass": db_pass,
            "plan": "free",
        })
        print("Proyecto creado:", project["id"], project.get("status"))
    ref = project["id"]
    for _ in range(60):
        health = call("GET", f"/projects/{ref}/health")
        statuses = {h.get("name"): h.get("status") for h in health} if isinstance(health, list) else {}
        print("Salud:", statuses)
        if statuses and all(s == "ACTIVE_HEALTHY" for s in statuses.values()):
            break
        time.sleep(10)
    for path in sorted(glob.glob(os.path.join(ROOT, "supabase/migrations/*.sql"))):
        name = os.path.basename(path)
        sql = open(path, encoding="utf-8").read()
        call("POST", f"/projects/{ref}/database/migrations", {"name": name[:-4], "query": sql})
        print("Migración aplicada:", name)
    keys = call("GET", f"/projects/{ref}/api-keys?reveal=true")
    public_key = None
    for k in keys if isinstance(keys, list) else []:
        if k.get("name") in ("anon", "publishable") or str(k.get("api_key", "")).startswith("sb_publishable_"):
            public_key = k.get("api_key")
    if not public_key:
        raise SystemExit("No se obtuvo la clave pública del proyecto")
    with open(os.path.join(ROOT, ".env.local"), "w", encoding="utf-8") as f:
        f.write(f"VITE_SUPABASE_URL=https://{ref}.supabase.co\n")
        f.write(f"VITE_SUPABASE_ANON_KEY={public_key}\n")
    check = call("POST", f"/projects/{ref}/database/query", {
        "query": "select count(*) as tables from pg_tables where schemaname='public';"
    })
    print("Verificación tablas públicas:", check)
    print("Listo. URL:", f"https://{ref}.supabase.co")

if __name__ == "__main__":
    main()
