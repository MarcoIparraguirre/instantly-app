import { Button } from '@/components/ui/Button';

export function LeadPageControls({page,isEs}:{page:{prev:boolean;next:boolean;back:()=>void;forward:()=>void;error?:string};isEs:boolean}) {
  return <div className="flex items-center gap-2">
    {page.error && <span role="alert">{page.error}</span>}
    <Button variant="secondary" size="sm" disabled={!page.prev} onClick={page.back}>{isEs?'Anterior':'Previous'}</Button>
    <Button variant="secondary" size="sm" disabled={!page.next} onClick={page.forward}>{isEs?'Siguiente':'Next'}</Button>
  </div>;
}
