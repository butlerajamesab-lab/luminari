"""Write the migration that brings a database built from the files to live's shape.

Runs in two passes, because dropping a differing table also drops what hangs
off it, and only the database knows what that was:

  build_alignment.py drops  LIVE FILES          > drops.sql
  (apply drops.sql to the file-built database and export it again)
  build_alignment.py full   LIVE FILES AFTER    > migration.sql

It never runs against live: the migration's first step refuses there.
"""
import re
import sys

from schema_dump import compare, read_objects, table_of

client_roles = "anon, authenticated, service_role, codex_readonly_user"

guard = """begin;

-- This file only rebuilds an empty database. It drops and recreates objects,
-- so it stops, before changing anything, wherever live objects or accounts exist.
do $guard$
begin
  if to_regclass('public.deadlines') is not null
     or to_regclass('public.registry_contacts') is not null
     or to_regclass('public.va_facilities') is not null
     or to_regnamespace('compat') is not null
     or exists (select 1 from auth.users) then
    raise exception 'live_schema_alignment_refused: this database already holds live objects or accounts';
  end if;
end
$guard$;

do $role$
begin
  if not exists (select 1 from pg_roles where rolname = 'codex_readonly_user') then
    create role codex_readonly_user nologin;
  end if;
end
$role$;

set local check_function_bodies = off;
set local client_min_messages = warning;
set local search_path = '';
"""


def drop_statements(live, built):
    _, only_built, different = compare(live, built)
    live_tables = {(k[1], k[2]) for k in live if k[0] == "TABLE"}
    drop_tables = {(k[1], k[2]) for k in different if k[0] == "TABLE"}
    for key in different:
        if key[0] != "SEQUENCE":
            continue
        for source in (built, live):
            owner = re.search(r"OWNED BY (\w+)\.(\w+)\.", source.get(("SEQUENCE OWNED BY", key[1], key[2]), ""))
            identity = re.search(r"ALTER TABLE (?:ONLY )?(\w+)\.(\w+) ALTER COLUMN", source[key])
            found = owner or identity
            if found and (found[1], found[2]) in live_tables:
                drop_tables.add((found[1], found[2]))
    # Identity in one place and a plain sequence in the other can sit under
    # different names, so compare how each shared table's id is filled.
    fills = lambda objects: {
        (m[1], m[2]) for k, text in objects.items() if k[0] == "SEQUENCE"
        for m in [re.search(r"ALTER TABLE (?:ONLY )?(\w+)\.(\w+) ALTER COLUMN", text)] if m
    }
    built_tables = {(k[1], k[2]) for k in built if k[0] == "TABLE"}
    drop_tables |= (fills(live) ^ fills(built)) & live_tables & built_tables

    out = []
    for key in different:
        if key[0] == "VIEW":
            out.append(f"drop view if exists {key[1]}.{key[2]} cascade;")
        elif key[0] == "MATERIALIZED VIEW":
            out.append(f"drop materialized view if exists {key[1]}.{key[2]} cascade;")
    # A name that is a table here and a view in live (or the reverse).
    relations = ("TABLE", "VIEW", "MATERIALIZED VIEW")
    live_kinds = {key[1:]: key[0] for key in live if key[0] in relations}
    for key in only_built:
        if key[0] in relations and key[1:] in live_kinds:
            out.append(f"drop {key[0].lower()} if exists {key[1]}.{key[2]} cascade;")
    out += [f"drop table if exists {s}.{t} cascade;" for s, t in sorted(drop_tables)]
    for key in only_built + different:
        if table_of(key) not in live_tables or table_of(key) in drop_tables:
            if key[0] != "INDEX":
                continue
        kind, schema, name = key
        child = name.split(" ", 1)[1] if " " in name else name
        if kind in ("CONSTRAINT", "FK CONSTRAINT", "CHECK CONSTRAINT"):
            out.append(f"alter table {schema}.{table_of(key)[1]} drop constraint if exists {child} cascade;")
        elif kind == "POLICY":
            out.append(f"drop policy if exists {child} on {schema}.{table_of(key)[1]};")
        elif kind == "TRIGGER":
            out.append(f"drop trigger if exists {child} on {schema}.{table_of(key)[1]};")
        elif kind == "INDEX":
            on = re.search(r" ON (?:ONLY )?(\w+)\.(\w+) ", built[key])
            if on and (on[1], on[2]) in live_tables and (on[1], on[2]) not in drop_tables:
                out.append(f"drop index if exists {schema}.{name};")
    for key in different:
        # A changed argument name cannot be replaced in place.
        if key[0] == "FUNCTION" and signature(live[key]) != signature(built[key]):
            out.append(f"drop function if exists {key[1]}.{key[2]} cascade;")
    return out


def signature(text):
    return re.sub(r"\s+", " ", text.split("LANGUAGE")[0])


def grant_target(key):
    """'TABLE x' -> 'TABLE public.x'; columns and schemas need no schema prefix."""
    kind, _, name = key[2].partition(" ")
    if kind == "SCHEMA":
        return f"SCHEMA {name}"
    if kind == "COLUMN":
        return None
    return f"{kind} {key[1]}.{name}"


def full_migration(live, built, after):
    missing, only_after, different = compare(live, after)
    out = [guard, "alter extension pg_trgm set schema extensions;"]
    out += drop_statements(live, built)
    schemas = sorted({k[2] for k in live if k[0] == "SCHEMA" and k[2] != "public"})
    made = [s for s in schemas if ("SCHEMA", "-", s) not in after]
    # pg_dump writes grants for objects created with no default grants.
    for kind in ("tables", "sequences", "functions"):
        out.append(f"alter default privileges for role postgres in schema public revoke all on {kind} from {client_roles}, postgres;")
    for key in missing:
        if key[0] in ("ACL", "DEFAULT ACL"):
            continue
        out.append(live[key])
    for key in different:
        if key[0] == "FUNCTION":
            out.append(re.sub(r"^CREATE FUNCTION", "CREATE OR REPLACE FUNCTION", live[key], count=1, flags=re.M))
        elif key[0] not in ("ACL", "DEFAULT ACL"):
            out.append(f"-- LEFT DIFFERENT: {key}")
    exists_live = {k for k in live}
    for key in [k for k in live if k[0] == "ACL"] + [k for k in only_after if k[0] == "ACL"]:
        if key in live and key in after and key not in different:
            continue
        target = grant_target(key)
        if key not in live and not object_exists(key, exists_live):
            continue
        if target and target != "SCHEMA public":
            out.append(f"REVOKE ALL ON {target} FROM PUBLIC, {client_roles};")
        callable_by_all = f"REVOKE ALL ON {target} FROM PUBLIC" not in live.get(key, "")
        if target and target.startswith(("FUNCTION", "PROCEDURE")) and callable_by_all:
            out.append(f"GRANT ALL ON {target} TO PUBLIC;")  # pg_dump leaves this default unsaid
        if key in live:
            out.append(live[key])
    for key in live:
        if key[0] == "DEFAULT ACL":
            out += [line for line in live[key].split("\n") if "FOR ROLE postgres" in line]
    out.append("commit;")
    return out


def object_exists(acl_key, live_keys):
    kind, _, name = acl_key[2].partition(" ")
    name = name.split("(")[0]
    return any(k[1] == acl_key[1] and k[2].split("(")[0] == name for k in live_keys if k[0] in ("TABLE", "VIEW", "MATERIALIZED VIEW", "SEQUENCE", "FUNCTION"))


if __name__ == "__main__":
    mode, paths = sys.argv[1], sys.argv[2:]
    dumps = [read_objects(path) for path in paths]
    print("\n".join(drop_statements(*dumps) if mode == "drops" else full_migration(*dumps)))
