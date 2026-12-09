"""Restore a trusted, application-schema custom dump on disposable PostgreSQL."""
import argparse
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
from time import monotonic
from disposable_postgres import disposable_cluster

SCHEMAS = ('misender', 'misender_staging')
TABLES = ('workspaces','campaigns','leads','sender_accounts','user_sessions','dispatch_attempts',
          'mailbox_tokens','cron_work','billing_quotes')

def restore_and_verify(run, archive, manifest, max_age_seconds, max_restore_seconds):
    start = monotonic()
    snapshot = datetime.fromisoformat(manifest['snapshot_utc'])
    age = (datetime.now(timezone.utc) - snapshot).total_seconds()
    if not 0 <= age <= max_age_seconds:
        raise ValueError('Snapshot outside the accepted recovery window')
    with archive.open('rb') as data:
        checksum = hashlib.sha256()
        for chunk in iter(lambda:data.read(1 << 20), b''):
            checksum.update(chunk)
        digest = checksum.hexdigest()
    if digest != manifest['sha256']:
        raise ValueError('Backup SHA-256 mismatch')
    counts = manifest['counts']
    if set(counts) != set(SCHEMAS) or any(set(counts[s]) != set(TABLES) for s in SCHEMAS):
        raise ValueError('Incomplete independent control counts')
    run('createdb','recovery')
    run('pg_restore','--no-owner','--exit-on-error','--dbname=recovery',archive)
    for schema in SCHEMAS:
        for table in TABLES:
            result = run('psql','-XqAt','-v','ON_ERROR_STOP=1','-d','recovery','-c',f"""
                SELECT count(*), has_table_privilege('service_role','{schema}.{table}','SELECT'),
                  has_table_privilege('anon','{schema}.{table}','SELECT') OR
                  has_table_privilege('authenticated','{schema}.{table}','SELECT') FROM {schema}.{table}""")
            if result != f"{counts[schema][table]}|t|f":
                raise ValueError(f'Recovery count or privilege mismatch for {schema}.{table}')
        run('psql','-XqAt','-v','ON_ERROR_STOP=1','-d','recovery','-c',f"""
            BEGIN; SET LOCAL ROLE service_role;
            SELECT count(*) FROM {schema}.lead_page('recovery-probe',NULL,NULL,'{{}}',1);
            SELECT count(*) FROM {schema}.claim_cron_work('dispatch','recovery-probe',1); ROLLBACK;""")
    duration = monotonic()-start
    if duration > max_restore_seconds:
        raise ValueError('Restore and verification exceeded the accepted time')
    return {'sha256':digest,'snapshot_age_seconds':round(age,2),'restore_and_check_seconds':round(duration,2),
            'verified_schema_tables':len(SCHEMAS)*len(TABLES),'verified_at':datetime.now(timezone.utc).isoformat()}

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--archive',type=Path,required=True)
    parser.add_argument('--manifest',type=Path,required=True)
    parser.add_argument('--max-age-seconds',type=int,required=True)
    parser.add_argument('--max-restore-seconds',type=int,required=True)
    args = parser.parse_args()
    manifest = json.loads(args.manifest.read_text(encoding='utf-8-sig'))
    with disposable_cluster() as (_, run, _query):
        print(json.dumps(restore_and_verify(run,args.archive,manifest,args.max_age_seconds,args.max_restore_seconds)))
