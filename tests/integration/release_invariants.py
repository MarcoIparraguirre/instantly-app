"""Verify OAuth storage, queue leases and lead reads with independent PostgreSQL clients."""
from concurrent.futures import ThreadPoolExecutor
import json

def check_mailbox_queue_pages(query):
    query("""INSERT INTO misender.workspaces(id,name,client_name,subscription_status)
        VALUES('other','other','other','active');
        INSERT INTO misender.campaigns(id,name,workspace_id,status) VALUES('other-c','Other','other','active');
        INSERT INTO misender.leads(id,email,workspace_id,campaign_id) VALUES('private','other@example.test','other','other-c');""")
    consume = """DELETE FROM misender.mailbox_consents WHERE state_hash='state' AND session_hash='sid'
        AND expires_at>now() RETURNING workspace_id"""
    query("""INSERT INTO misender.mailbox_consents(state_hash,session_hash,workspace_id,provider,verifier,nonce)
        VALUES('state','sid','tenant','google','fixture','nonce');""")
    assert not query(consume.replace("='sid'","='other'"))
    with ThreadPoolExecutor(max_workers=8) as pool:
        assert list(pool.map(lambda _:query(consume),range(8))).count('tenant') == 1
        connect = """SELECT misender.connect_mailbox('tenant','mail@example.test','google',
          'enc:v1:fixture','enc:v1:fixture',now()+interval '1 hour')"""
        list(pool.map(lambda _:query(connect),range(4)))
        assert query("SELECT count(*),max(version) FROM misender.mailbox_tokens") == '1|4'
        query("UPDATE misender.mailbox_tokens SET expires_at=now()")
        renew = "SELECT misender.claim_mailbox_refresh('tenant',account_id,4) FROM misender.mailbox_tokens"
        assert list(pool.map(lambda _:query(renew),range(8))).count('t')==1
        claim = "SELECT lease_id FROM misender.claim_cron_work('dispatch','tenant',4)"
        leases = list(filter(None,pool.map(lambda _:query(claim),range(8))))
        assert len(leases)==1
        assert query("SELECT count(*) FROM misender.claim_cron_work('dispatch','other',4)")=='1'
        query("UPDATE misender.cron_work SET due_at=now() WHERE kind='dispatch' AND resource_id='c'")
        newer = query(claim)
        assert newer and newer != leases[0]
        assert query(f"SELECT misender.finish_cron_work('{leases[0]}',true)")=='f'
        assert query(f"SELECT misender.finish_cron_work('{newer}',false)")=='t'
        assert not query(claim)
        assert query("SELECT failure_count,due_at>now() FROM misender.cron_work WHERE resource_id='c'")=='1|t'
        query("UPDATE misender.cron_work SET due_at=now() WHERE resource_id='c'")
        assert query(f"SELECT misender.finish_cron_work('{query(claim)}',true)")=='t'
        query("UPDATE misender.cron_work SET due_at=now() WHERE resource_id='c'")
        assert query(f"SELECT misender.finish_cron_work('{query(claim)}',true,true)")=='t'
        assert query(claim)
        assert query("SELECT failure_count,last_success IS NOT NULL FROM misender.cron_work WHERE resource_id='c'")=='0|t'
    query("""INSERT INTO misender.leads(id,email,workspace_id,campaign_id,processing_context)
        SELECT 'page-'||lpad(i::text,3,'0'),i||'@example.test','tenant','c',
        jsonb_build_object('source','source-'||i,'countryCode',CASE WHEN i%2=0 THEN 'AR' ELSE 'UY' END)
        FROM generate_series(1,230) i;""")
    def page(after):
        cursor = "'"+after+"'" if after else 'NULL'
        return query(f"SELECT id FROM misender.lead_page('tenant','c',{cursor},'{{}}',100) ORDER BY id").splitlines()
    a = page(None)
    b = page(a[-1])
    c = page(b[-1])
    assert [len(a),len(b),len(c)] == [100,100,31] and len(set(a+b+c))==231 and 'private' not in a+b+c
    assert query("SELECT sum(quantity) FROM misender.lead_overview('tenant')")=='231'
    assert query("""SELECT count(*) FROM misender.lead_page('tenant','c',NULL,'{"country":"AR","q":"source-"}',100)""")=='100'
    assert query("SELECT count(*) FROM misender.dispatch_candidates('tenant','c',3) WHERE id='l'")=='0'
    assert query("SELECT count(*) FROM misender.dispatch_candidates('tenant','c',3)")=='3'
    assert query("SELECT count(*) FROM misender.inbox_matches('tenant',ARRAY['other@example.test'])")=='0'
    review = json.loads(query("SELECT misender.lead_market_review('tenant','c')"))
    assert set(review['countries'])=={'AR','UY','UNKNOWN'} and review['count']==231
    assert len(json.loads(query("SELECT misender.lead_facets('tenant')"))['sources'])==100
    print('One-use consent, concurrent reconnection, isolated leases, fencing, backoff, expiry, three keyset pages and aggregates passed',flush=True)
    query("""UPDATE misender.campaigns SET schedule='{"dailyLimit":2,"timezone":"UTC"}' WHERE id='c';
          UPDATE misender.leads SET status='completed',last_contacted_at=now() WHERE id='page-001';""")
    assert query("SELECT misender.reserve_delivery('tenant','c','page-002',1,'sender')")=='f'
    query("UPDATE misender.campaigns SET schedule='{}' WHERE id='c'")
    assert query("SELECT misender.campaign_daily_contacts('tenant','c','UTC')")=='1'
    assert query("SELECT count(*) FROM misender.dispatch_candidates('other','c',3,true)")=='0'
