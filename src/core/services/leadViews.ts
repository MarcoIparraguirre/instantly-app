import { NextResponse } from 'next/server';
import { container } from '@/core/container';
import { supabase } from '@/core/supabase/client';
import { leadFromRow, SupabaseLeadRepository } from '@/core/storage/supabase/SupabaseLeadRepository';
import { readPages } from '@/core/storage/supabase/readPages';
import { collectCampaignCountryCodes, getEligibleLeadsForDispatch } from './MarketReviewGuard';
import { summarizeLeads, type LeadCount } from './leadOverview';

export async function leadView(params: URLSearchParams, workspace: string) {
  const campaign = params.get('campaignId') || null;
  const view = params.get('view');
  const sql = process.env.NODE_ENV==='production' || container.leadRepo instanceof SupabaseLeadRepository;
  const rows = sql ? [] : await container.leadRepo.getLeads(campaign || undefined,workspace);
  if (view === 'overview') {
    if (!sql) return NextResponse.json(summarizeLeads(rows));
    return NextResponse.json(await readPages<LeadCount>(async(offset,size)=>{
      const {data,error} = await supabase.rpc('lead_overview',{p_workspace:workspace}).order('campaign_id').order('status').range(offset,offset+size-1);
      if (error) throw error;
      return data || [];
    }));
  }
  if (view === 'review') {
    if (!campaign) return NextResponse.json({error:'Campaign required'},{status:400});
    if (sql) {
      const {data,error}=await supabase.rpc('lead_market_review',{p_workspace:workspace,p_campaign:campaign});
      if (error) throw error;
      return NextResponse.json(data);
    }
    const c=await container.campaignRepo.getCampaignById(campaign);
    const eligible=c && (c.workspaceId || 'ws-primary')===workspace ? getEligibleLeadsForDispatch(c,rows) : [];
    return NextResponse.json({count:eligible.length,countries:collectCampaignCountryCodes(eligible)});
  }
  if (view === 'facets') {
    if (!sql) return NextResponse.json({countries:[...new Set(rows.map(r=>r.processingContext?.countryCode).filter(Boolean))],
      sources:[...new Set(rows.map(r=>r.processingContext?.source).filter(Boolean))]});
    const {data,error}=await supabase.rpc('lead_facets',{p_workspace:workspace});
    if(error) throw error;
    return NextResponse.json(data);
  }
  if (view !== 'page') return NextResponse.json({error:'Unknown view'},{status:400});
  const limit=Number(params.get('limit') || 100);
  if (!Number.isInteger(limit) || limit<1 || limit>100) return NextResponse.json({error:'Invalid page size'},{status:400});
  const after=params.get('after') || null;
  const filters=Object.fromEntries(['status','country','source','audience','q','email','id'].filter(k=>params.get(k)).map(k=>[k,params.get(k)!]));
  let items=rows;
  if(sql) {
    const {data,error}=await supabase.rpc('lead_page',{p_workspace:workspace,p_campaign:campaign,p_after:after,p_filters:filters,p_limit:limit+1}).order('id');
    if(error) throw error;
    items=(data || []).map(leadFromRow);
  } else {
    items=rows.filter(l=>(!after || l.id>after) && (!filters.status || filters.status===l.status) &&
      (!filters.id || filters.id===l.id) && (!filters.email || filters.email.toLowerCase()===l.email.toLowerCase()) &&
      (!filters.country || filters.country===l.processingContext?.countryCode) && (!filters.source || filters.source===l.processingContext?.source) &&
      (!filters.audience || filters.audience===l.processingContext?.audienceType) && (!filters.q || JSON.stringify(l).toLowerCase().includes(filters.q.toLowerCase())))
      .sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  }
  return NextResponse.json({items:items.slice(0,limit),next:items.length>limit?items[limit-1].id:null});
}
