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
    migrations = sorted((root / 'supabase/migrations').glob('*.sql'), key=lambda p:p.name.split('_')[0])
    assert len({p.name.split('_')[0] for p in migrations}) == len(migrations)
    for path in migrations:
        execute(path.name, path.read_text(encoding='utf-8-sig'))
    for schema in ['misender', 'misender_staging']:
        execute(schema+' isolation and accounting', f"""
        SET search_path={schema},pg_catalog;
        DO $test$ DECLARE total integer; BEGIN
        IF has_schema_privilege('authenticated','{schema}','USAGE') OR
          has_table_privilege('anon','{schema}.leads','SELECT') OR
          NOT has_table_privilege('service_role','{schema}.leads','INSERT') THEN RAISE EXCEPTION 'unexpected privileges'; END IF;
        INSERT INTO workspaces(id,name,client_name,credits,subscription_status) VALUES('test','test','test',5,'active');
        IF consume_credits('test',3,5) IS DISTINCT FROM 2 OR consume_credits('test',3,5) IS NOT NULL THEN RAISE EXCEPTION 'credit failure'; END IF;
        PERFORM * FROM take_rate_limit('key','test',60000);
        SELECT hits INTO total FROM take_rate_limit('key','test',60000);
        IF total<>2 THEN RAISE EXCEPTION 'rate limit failure'; END IF;
        PERFORM apply_billing_event('{{"id":"evt","workspaceId":"test","provider":"test","eventType":"approved"}}','{{"credits":10}}');
        PERFORM consume_credits('test',1,10);
        PERFORM apply_billing_event('{{"id":"evt","workspaceId":"test","provider":"test","eventType":"approved"}}','{{"credits":10}}');
        IF (SELECT credits FROM workspaces WHERE id='test')<>9 THEN RAISE EXCEPTION 'duplicate credit'; END IF;
        INSERT INTO sender_accounts(id,name,email,workspace_id,daily_limit) VALUES('snd','snd','sender@example.test','test',2);
        INSERT INTO campaigns(id,workspace_id,name,status,sender_account_ids) VALUES('camp','test','test','active',ARRAY['snd']);
        INSERT INTO leads(id,email,workspace_id,campaign_id) VALUES('lead','lead@example.test','test','camp');
        IF NOT reserve_delivery('test','camp','lead',1,'snd') THEN RAISE EXCEPTION 'delivery not reserved'; END IF;
        IF reserve_delivery('test','camp','lead',1,'snd') THEN RAISE EXCEPTION 'double reservation'; END IF;
        PERFORM finish_delivery('camp','lead',1,'completed',1,'Completado');
        PERFORM finish_delivery('camp','lead',1,'completed',1,'Completado');
        IF (SELECT total_sent FROM sender_accounts WHERE id='snd')<>1 THEN RAISE EXCEPTION 'double delivery'; END IF;
        IF NOT track_contact('camp','lead',true) OR track_contact('camp','lead',true) THEN RAISE EXCEPTION 'tracking replay'; END IF;
        PERFORM advance_inbox_cursor('test','snd','epoch',100);
        PERFORM advance_inbox_cursor('test','snd','epoch',35);
        IF (SELECT last_uid FROM inbox_cursors WHERE account_id='snd')<>100 THEN RAISE EXCEPTION 'cursor regressed'; END IF;
        PERFORM erase_contact('test','lead@example.test','lead','sha256:test');
        PERFORM erase_contact('test','lead@example.test','lead','sha256:test');
        IF (SELECT count(*) FROM blocklist WHERE workspace_id='test' AND value='sha256:test')<>1 THEN RAISE EXCEPTION 'duplicate suppression'; END IF;
        IF EXISTS(SELECT FROM leads WHERE id='lead') THEN RAISE EXCEPTION 'erasure failed'; END IF;
        END $test$;
        """)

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
