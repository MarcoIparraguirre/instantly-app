"""Run all migrations against an offline disposable PostgreSQL cluster (no socket)."""
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

root = Path(__file__).resolve().parents[2]
pg_bin = Path(os.environ.get('PG_BIN') or Path(shutil.which('pg_config') or 'pg_config').parent)
if not (pg_bin / ('initdb.exe' if os.name == 'nt' else 'initdb')).exists():
    pg_bin = Path(subprocess.check_output(['pg_config', '--bindir'], text=True).strip())

with tempfile.TemporaryDirectory(prefix='sendipides-pg-') as tmp:
    data = Path(tmp) / 'data'
    subprocess.run([pg_bin / 'initdb', '-D', data, '-U', 'postgres', '-A', 'trust', '--no-sync', '--encoding=UTF8', '--locale=C'], check=True, stdout=subprocess.DEVNULL)
    def execute(label, sql):
        # In single-user mode -j reads commands through semicolon + empty line.
        sql = re.sub(r'\n[ \t]*\n', '\n', sql.strip())
        result = subprocess.run([pg_bin / 'postgres', '--single', '-D', data, '-j', 'postgres'],
                                input=sql+'\n\n', capture_output=True, encoding='utf-8', errors='replace')
        if result.returncode or re.search(r'(ERROR|FATAL|PANIC):',result.stderr):
            raise RuntimeError(label+'\n'+result.stderr[:4000])
        print(label, flush=True)
    execute('roles', 'CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS; CREATE ROLE authenticator;')
    # The legacy repository has two migrations on November 18; schema creation precedes RLS.
    def migration_order(path):
        date, description = path.name.split('_', 1)
        return date, 0 if description == 'production_and_saas_schema.sql' else 1, description
    for path in sorted((root / 'supabase/migrations').glob('*.sql'), key=migration_order):
        execute(path.name, path.read_text(encoding='utf-8-sig'))
    for schema in ('misender', 'misender_staging'):
        execute(schema + ' agency ownership', f"""
        DO $test$ BEGIN
          PERFORM owner_id, owner_email FROM {schema}.workspaces LIMIT 0;
          PERFORM email, role_id FROM {schema}.user_profiles LIMIT 0;
          PERFORM workspace_id FROM {schema}.leads LIMIT 0;
        END $test$;
        """)

    execute('production access roles', """
        DO $test$ BEGIN
          IF has_schema_privilege('anon','misender','USAGE') OR
             has_schema_privilege('authenticated','misender','USAGE') OR
             has_table_privilege('authenticated','misender.user_profiles','UPDATE') OR
             NOT has_table_privilege('service_role','misender.user_profiles','SELECT') THEN
            RAISE EXCEPTION 'unexpected access to application profiles';
          END IF;
        END $test$;
        SET ROLE service_role;
        SELECT id FROM misender.workspaces LIMIT 1;
        RESET ROLE;
    """)
