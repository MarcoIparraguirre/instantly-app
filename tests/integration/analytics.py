"""Exercise analytics against real, disposable PostgreSQL; never uses deployed credentials."""
import json
from pathlib import Path
from disposable_postgres import disposable_cluster

root = Path(__file__).resolve().parents[2]
with disposable_cluster() as (_, run, query):
    migrations = sorted((root / 'supabase/migrations').glob('*.sql'), key=lambda p: p.name.split('_')[0])
    for migration in migrations:
        if migration.name.startswith('20261211000000'):
            for ns in ('misender', 'misender_staging'):
                query(f"""INSERT INTO {ns}.workspaces(id,name,client_name,subscription_status,max_leads) VALUES('analytics-w','Analytics','Test','active',5000);
                  INSERT INTO {ns}.campaigns(id,name,workspace_id,status) VALUES('analytics-c','Test','analytics-w','active');
                  INSERT INTO {ns}.sender_accounts(id,name,email,workspace_id,daily_limit) VALUES('analytics-s','Test','sender@example.test','analytics-w',5000);
                  INSERT INTO {ns}.leads(id,email,workspace_id,campaign_id,status) VALUES('legacy','legacy@example.test','analytics-w','analytics-c','replied');
                  INSERT INTO {ns}.dispatch_attempts(campaign_id,lead_id,workspace_id,sender_id,step_number,state,created_at)
                  VALUES('analytics-c','legacy','analytics-w','analytics-s',1,'completed','2026-11-29T12:00:00Z');""")
        run('psql', '-X', '-q', '-1', '-v', 'ON_ERROR_STOP=1', '-f', migration)
    for ns in ('misender', 'misender_staging'):
        def report(start='2026-12-01', end='2026-12-03', zone='America/Buenos_Aires', campaign=None, bucket='day'):
            def literal(value): return "'" + value + "'" if value else 'NULL'
            return json.loads(query(f"SELECT {ns}.analytics_report('analytics-w',{literal(campaign)},{literal(start)},{literal(end)},'{zone}','{bucket}')"))
        baseline = report(None, None)
        assert baseline['totals']['sent'] == 1 and baseline['totals']['replied'] == 1
        assert baseline['coverage']['legacy'] == 2 and baseline['coverage']['undated'] == 1
        assert report()['totals']['replied'] == 0
        query(f"""INSERT INTO {ns}.leads(id,email,workspace_id,campaign_id) VALUES('a','a@example.test','analytics-w','analytics-c'),('b','b@example.test','analytics-w','analytics-c');
          INSERT INTO {ns}.analytics_events(campaign_id,lead_id,workspace_id,kind,event_key,occurred_at) VALUES
            ('analytics-c','a','analytics-w','sent','1','2026-12-01T03:00:00Z'),
            ('analytics-c','a','analytics-w','sent','2','2026-12-04T02:59:59Z'),
            ('analytics-c','a','analytics-w','opened','unique','2026-12-01T04:00:00Z'),
            ('analytics-c','a','analytics-w','clicked','unique','2026-12-01T05:00:00Z'),
            ('analytics-c','a','analytics-w','replied','unique','2026-12-02T04:00:00Z'),
            ('analytics-c','b','analytics-w','bounced','unique','2026-12-01T12:00:00Z');""")
        data = report()
        assert data['totals'] == dict(sent=2,reached=1,opened=1,clicked=1,replied=1,bounced=1,unsubscribed=0), data
        assert data['cohort'] == dict(reached=1,attempted=2,opened=1,clicked=1,replied=1,bounced=1), data
        assert data['history'][0]['date']=='2026-12-01' and data['history'][-1]['date']=='2026-12-03'
        assert report(bucket='week')['history'][0]['date']=='2026-11-30'
        assert report(zone='UTC')['totals']['sent']==1
        assert report(campaign='foreign')['totals']['sent']==0
        query(f"""INSERT INTO {ns}.workspaces(id,name,client_name,subscription_status) VALUES('private-w','Private','Private','active');
          INSERT INTO {ns}.campaigns(id,name,workspace_id,status) VALUES('private-c','Private','private-w','active');
          INSERT INTO {ns}.leads(id,email,workspace_id,campaign_id) VALUES('private-l','private@example.test','private-w','private-c');
          INSERT INTO {ns}.analytics_events(campaign_id,lead_id,workspace_id,kind,event_key,occurred_at)
            VALUES('private-c','private-l','private-w','sent','1','2026-12-01T12:00:00Z');""")
        assert report()['totals']['sent']==2
        query(f"""INSERT INTO {ns}.leads(id,email,workspace_id,campaign_id) VALUES('live','live@example.test','analytics-w','analytics-c');
          SELECT {ns}.reserve_delivery('analytics-w','analytics-c','live',1,'analytics-s');
          SELECT {ns}.finish_delivery('analytics-c','live',1,'completed',1,'Completed');
          SELECT {ns}.finish_delivery('analytics-c','live',1,'completed',1,'Completed');
          SELECT {ns}.track_contact('analytics-c','live',true);
          SELECT {ns}.track_contact('analytics-c','live',true);""")
        assert query(f"SELECT count(*) FROM {ns}.analytics_events WHERE lead_id='live' AND kind='sent'")=='1'
        assert query(f"SELECT count(*) FROM {ns}.analytics_events WHERE lead_id='live' AND kind='clicked'")=='1'
        assert query(f"SELECT count(*) FROM {ns}.analytics_events WHERE lead_id='live' AND kind='opened'")=='0'
        query(f"""SELECT {ns}.track_contact('analytics-c','live',false);
          SELECT {ns}.track_contact('analytics-c','live',false);
          UPDATE {ns}.leads SET status='replied' WHERE id='live';
          UPDATE {ns}.leads SET status='opened' WHERE id='live';
          UPDATE {ns}.leads SET status='replied' WHERE id='live';""")
        assert query(f"SELECT count(*) FROM {ns}.analytics_events WHERE lead_id='live' AND kind='replied'")=='1'
        assert query(f"SELECT count(*) FROM {ns}.analytics_events WHERE lead_id='live' AND kind='opened'")=='1'
        assert query(f"SELECT coalesce((stats->>'opportunities')::int,0) FROM {ns}.campaigns WHERE id='analytics-c'")=='0'
        # More than a PostgREST page: SQL aggregation must count all observations.
        query(f"""INSERT INTO {ns}.leads(id,email,workspace_id,campaign_id)
          SELECT 'bulk-'||i,i||'@example.test','analytics-w','analytics-c' FROM generate_series(1,1200) i;
          INSERT INTO {ns}.analytics_events(campaign_id,lead_id,workspace_id,kind,event_key,occurred_at)
          SELECT 'analytics-c','bulk-'||i,'analytics-w','sent','1','2026-12-02T12:00:00Z' FROM generate_series(1,1200) i;""")
        assert report()['totals']['sent']==1202
        assert query(f"SELECT has_table_privilege('anon','{ns}.analytics_events','SELECT')")=='f'
        assert query(f"SELECT has_function_privilege('authenticated','{ns}.analytics_report(text,text,date,date,text,text)','EXECUTE')")=='f'
        query(f"DELETE FROM {ns}.leads WHERE id='live'")
        assert query(f"SELECT count(*) FROM {ns}.analytics_events WHERE lead_id='live'")=='0'
        # Exercise the same execution role used by the API and trigger writers.
        assert json.loads(query(f"SET ROLE service_role; SELECT {ns}.analytics_report('analytics-w'); RESET ROLE;"))['totals']['sent']==1203
        print(ns + ': backfill, triggers, deduplication, rates, timezone, scope, 1200 rows and erasure passed', flush=True)
