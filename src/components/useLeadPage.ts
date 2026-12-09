'use client';
import {useEffect,useState} from 'react';
import type {Lead} from '@/types';

export function useLeadPage(workspace: string, query: string, revision=0) {
  const scope=JSON.stringify([workspace,query]);
  const [position,setPosition]=useState<{scope:string; cursors:string[]}>({scope:'',cursors:[]});
  const cursors=position.scope===scope?position.cursors:[];
  const cursor=cursors.at(-1) || '';
  const url='/api/leads?view=page&workspaceId='+encodeURIComponent(workspace)+'&after='+encodeURIComponent(cursor)+'&'+query;
  const [page,setPage]=useState<{url:string;items:Lead[];next:string|null;error?:string}>({url:'',items:[],next:null});
  useEffect(()=>{
    if (!workspace) return;
    const controller=new AbortController();
    fetch(url,{signal:controller.signal,cache:'no-store'}).then(async r=>{
      if(!r.ok) throw new Error('No se pudo cargar la página de contactos.');
      const data=await r.json();
      if(!controller.signal.aborted) setPage({url,items:data.items,next:data.next});
    }).catch(e=>{if(!controller.signal.aborted) setPage({url,items:[],next:null,error:e.message});});
    return ()=>controller.abort();
  },[workspace,url,revision]);
  const current=page.url===url;
  return {items:current?page.items:[], next:current && !!page.next, prev:cursors.length>0,error:current?page.error:undefined,
    forward:()=>{if(current && page.next)setPosition({scope,cursors:[...cursors,page.next]});},
    back:()=>setPosition({scope,cursors:cursors.slice(0,-1)})};
}
