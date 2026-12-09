"""Concurrent clients, recovery and capacity checks against an isolated PostgreSQL instance."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import hashlib
import json
import sys
from pathlib import Path
from disposable_postgres import disposable_cluster
from recovery import restore_and_verify, TABLES
from release_invariants import check_mailbox_queue_pages

root = Path(__file__).resolve().parents[2]
with disposable_cluster() as (directory, run, query):
    for migration in sorted((root/'supabase/migrations').glob('*.sql'),key=lambda p:p.name.split('_')[0]):
        run('psql','-X','-q','-1','-v','ON_ERROR_STOP=1','-f',migration)
    query("INSERT INTO misender.workspaces(id,name,client_name,subscription_status,credits) VALUES('tenant','test','test','active',4);")
    with ThreadPoolExecutor(max_workers=8) as clients:
        results = list(clients.map(lambda _:query("SELECT misender.consume_credits('tenant',1,4)"),range(16)))
        assert sorted(filter(None,results))==['0','1','2','3'],results
        results = list(clients.map(lambda _:query("SELECT hits FROM misender.take_rate_limit('k','suite',60000)"),range(16)))
        assert sorted(map(int,results))==list(range(1,17)),results
        query("""INSERT INTO misender.sender_accounts(id,name,email,workspace_id,daily_limit) VALUES('sender','Sender','sender@example.test','tenant',2);
                 INSERT INTO misender.campaigns(id,workspace_id,name,status,sender_account_ids) VALUES('c','tenant','Campaign','active',ARRAY['sender']);
                 INSERT INTO misender.leads(id,email,workspace_id,campaign_id) VALUES('l','lead@example.test','tenant','c');""")
        reservations = list(clients.map(lambda _:query("SELECT misender.reserve_delivery('tenant','c','l',1,'sender')"),range(16)))
        assert reservations.count('t') == 1 and reservations.count('f') == 15, reservations
    check_mailbox_queue_pages(query)
    archive = directory/'sample.dump'
    run('pg_dump','-Fc','-n','misender','-n','misender_staging','-f',archive)
    manifest = {'sha256': hashlib.sha256(archive.read_bytes()).hexdigest(),
                'snapshot_utc': datetime.now(timezone.utc).isoformat(),
                'counts':{ns:{t:int(query(f'SELECT count(*) FROM {ns}.{t}')) for t in TABLES}
                          for ns in ['misender','misender_staging']}}
    print(json.dumps(restore_and_verify(run, archive, manifest, 3600, 120)), flush=True)
    print('16 credit requests, 16 rate-limit requests, 16 delivery claims and PostgreSQL restore passed', flush=True)
    if '--capacity' in sys.argv:
        query("UPDATE misender.workspaces SET max_leads=110000 WHERE id='tenant'")
        previous = 0
        for total in [100, 1000, 10000, 100000]:
            query(f"""INSERT INTO misender.leads(id,workspace_id,campaign_id,email)
                SELECT 'cap-'||i,'tenant','c','test-'||i||'@example.test' FROM generate_series({previous+1},{total}) AS i;
                ANALYZE misender.leads;""")
            previous = total
            for label, sql in {
                'page': "SELECT * FROM misender.lead_page('tenant','c',NULL,'{}',101)",
                'overview': "SELECT * FROM misender.lead_overview('tenant')",
                'dispatch': "SELECT * FROM misender.dispatch_candidates('tenant','c',3)",
            }.items():
                plan = json.loads(query('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) '+sql))[0]
                print(f"{total+231} leads, {label}: {plan['Execution Time']} ms, {plan['Plan']['Actual Rows']} rows",flush=True)
