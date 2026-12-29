#!/usr/bin/env python3
"""Pruebas SQL en PostgreSQL embebido (sin tocar Supabase real).

Levanta un Postgres temporal con pgserver, crea el stub mínimo de auth
(igual que supabase/tests/rls_tests.sql), aplica TODAS las migraciones de
supabase/migrations/ en orden y corre las pruebas de supabase/tests/
(rls_tests.sql usa meta-comandos de psql, por eso todo va por psql).

Uso (dependencias solo de desarrollo, fuera del bundle):
  python3 -m venv /tmp/pgvenv
  /tmp/pgvenv/bin/pip install pgserver "psycopg[binary]"
  /tmp/pgvenv/bin/python scripts/test-sql.py [--install-sql]

--install-sql prueba supabase/install.sql desde cero en vez de las
migraciones sueltas (debe dar el mismo resultado).
"""
import glob
import os
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

STUB = """
create schema auth;
create table auth.users (id uuid primary key, email text);
create or replace function auth.uid() returns uuid language sql stable as
$$ select nullif(current_setting('app.current_user_id', true), '')::uuid $$;
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
grant usage on schema public, auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
grant select on auth.users to authenticated, service_role;
-- Stub mínimo de Supabase Storage (migración 014): en el proyecto real
-- storage.buckets/objects ya existen con RLS; aquí se imita lo justo para
-- que las políticas por tienda se prueben en el Postgres embebido.
create schema storage;
create table storage.buckets (
  id text primary key, name text not null,
  public boolean not null default false,
  file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets (id),
  name text, owner uuid, metadata jsonb,
  created_at timestamptz not null default now());
alter table storage.objects enable row level security;
grant usage on schema storage to anon, authenticated, service_role;
grant select on storage.buckets to anon, authenticated, service_role;
grant select, insert, update, delete on storage.objects
  to anon, authenticated, service_role;
"""


def find_psql() -> str:
    import pgserver

    base = os.path.dirname(pgserver.__file__)
    for candidate in glob.glob(os.path.join(base, "**", "psql"), recursive=True):
        if os.access(candidate, os.X_OK):
            return candidate
    raise SystemExit("No se encontró el binario psql dentro de pgserver")


def run_psql(psql: str, uri: str, label: str, sql: str | None = None,
             path: str | None = None) -> None:
    cmd = [psql, uri, "-v", "ON_ERROR_STOP=1", "-q"]
    if path:
        cmd += ["-f", path]
    print(f"→ {label}")
    result = subprocess.run(cmd, input=sql, text=True,
                            capture_output=True)
    if result.returncode != 0:
        print(result.stdout)
        print(result.stderr, file=sys.stderr)
        raise SystemExit(f"FALLO en {label}")
    tail = [line for line in result.stdout.splitlines() if "OK" in line]
    for line in tail:
        print(f"  {line.strip()}")


def main() -> None:
    import pgserver

    use_install = "--install-sql" in sys.argv
    psql = find_psql()
    with tempfile.TemporaryDirectory() as data_dir:
        server = pgserver.get_server(data_dir)
        uri = server.get_uri()
        run_psql(psql, uri, "stub de auth (solo local)", sql=STUB)
        if use_install:
            run_psql(psql, uri, "supabase/install.sql",
                     path=os.path.join(ROOT, "supabase/install.sql"))
        else:
            migrations = sorted(glob.glob(
                os.path.join(ROOT, "supabase/migrations/*.sql")))
            for migration in migrations:
                run_psql(psql, uri, os.path.relpath(migration, ROOT),
                         path=migration)
        for test in sorted(glob.glob(
                os.path.join(ROOT, "supabase/tests/*_tests.sql"))):
            run_psql(psql, uri, os.path.relpath(test, ROOT), path=test)
    print("OK: migraciones + pruebas SQL en Postgres embebido")


if __name__ == "__main__":
    main()
