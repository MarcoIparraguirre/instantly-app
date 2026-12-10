'use client';

import { AlertTriangle } from 'lucide-react';
import { Campaign, Lead } from '@/types';
import { CollapsibleNotice } from '@/components/ui/Notice';
import {
  collectCampaignCountryCodes,
  getEligibleLeadsForDispatch,
  REVIEW_STATUS_DATE,
} from '@/core/services/MarketReviewGuard';

const COUNTRY_NAMES: Record<string, { es: string; en: string }> = {
  AR: { es: 'Argentina', en: 'Argentina' },
  BR: { es: 'Brasil', en: 'Brazil' },
  CL: { es: 'Chile', en: 'Chile' },
  CO: { es: 'Colombia', en: 'Colombia' },
  MX: { es: 'México', en: 'Mexico' },
  PE: { es: 'Perú', en: 'Peru' },
};

const PRELIMINARY_OFFICIAL_COUNTRIES = new Set(['AR', 'BR', 'CL', 'CO', 'MX', 'PE']);

export interface MarketReviewSummary {
  statusLine: string;
  consequencesLine: string;
  disclaimerLine: string;
  bullets: string[];
}

export function getMarketReviewSummary(countryCodes: string[], isEs: boolean): MarketReviewSummary {
  const countries = Array.from(
    new Set(
      countryCodes
        .map((code) => code.trim().toUpperCase())
        .filter(Boolean)
    )
  );
  const preliminary = countries
    .filter((code) => PRELIMINARY_OFFICIAL_COUNTRIES.has(code))
    .map((code) => COUNTRY_NAMES[code][isEs ? 'es' : 'en']);
  const unassessed = countries.filter(
    (code) => code === 'OTHER' || code === 'UNKNOWN' || !COUNTRY_NAMES[code]
  );

  const statusMessages: string[] = [];
  const bullets: string[] = [];

  if (preliminary.length > 0) {
    const names = preliminary.join(', ');
    statusMessages.push(
      isEs
        ? `La revisión de fuentes oficiales para ${names} es preliminar y no equivale a validación legal local.`
        : `The official-source review for ${names} is preliminary and is not local legal validation.`
    );
    bullets.push(
      isEs
        ? `Cobertura preliminar (${names}): se identificaron normas vigentes y reformas recientes en fuentes oficiales (incluyendo LFPDPPP 2025 en México, D.S. 016-2024-JUS y Ley 32323 en Perú, y transición de Ley 21.719/21.855 en Chile), pendientes de criterio legal local.`
        : `Preliminary coverage (${names}): official primary frameworks and recent reforms were identified (including Mexico LFPDPPP 2025, Peru D.S. 016-2024-JUS and Law 32323, and Chile Law 21.719/21.855 transition), still requiring local legal counsel.`
    );
  }

  if (unassessed.length > 0 || countries.length === 0) {
    const msg = isEs
      ? 'No hay una revisión documentada para uno o más países o la ubicación del destinatario es desconocida.'
      : 'No documented review is available for one or more countries, or the recipient location is unknown.';
    statusMessages.push(msg);
    bullets.push(msg);
  }

  const reviewDate = isEs ? '01/12/2026' : REVIEW_STATUS_DATE;
  const statusLine = `${isEs ? 'Estado de revisión al' : 'Review status as of'} ${reviewDate}: ${statusMessages.join(' ')}`;
  const consequencesLine = isEs
    ? 'Si se incumplen requisitos aplicables, las consecuencias podrían incluir investigaciones o medidas administrativas, multas, órdenes de cesar contactos o tratamientos, reclamaciones y costos legales o reputacionales. Dependen del país, los hechos, la escala y el rol de cada parte.'
    : "If applicable requirements are violated, consequences could include regulatory inquiries or measures, fines, orders to stop outreach or processing, claims, and legal or reputational costs. Outcomes depend on the country, facts, scale, and each party's role.";
  const disclaimerLine = isEs
    ? 'Esta advertencia no determina que exista una infracción ni reemplaza el asesoramiento jurídico. Valida localmente el origen y uso de los datos, los avisos, las exclusiones y las reglas de contacto antes de enviar.'
    : 'This warning does not determine that a violation has occurred and is not legal advice. Confirm locally the data source and use, notices, suppression controls, and contact rules before sending.';

  return {
    statusLine,
    consequencesLine,
    disclaimerLine,
    bullets,
  };
}

export function getMarketReviewWarning(countryCodes: string[], isEs: boolean): string {
  const { statusLine, consequencesLine, disclaimerLine } = getMarketReviewSummary(countryCodes, isEs);
  return [statusLine, consequencesLine, disclaimerLine].filter(Boolean).join(' ');
}

/**
 * Builds consistent, cancel-first confirmation options for activating or sending a campaign.
 */
export function buildMarketReviewConfirmOptions(
  campaign: Campaign,
  leads: Lead[],
  isEs: boolean,
  mode: 'activate' | 'send' = 'send'
) {
  const campaignLeads = leads.filter((l) => l.campaignId === campaign.id);
  const eligibleLeads = getEligibleLeadsForDispatch(campaign, campaignLeads);
  const countryCodes = collectCampaignCountryCodes(eligibleLeads);
  return {eligibleLeads,...reviewConfirmation(eligibleLeads.length,countryCodes,isEs,mode)};
}

export async function loadReviewConfirmation(campaign: Campaign, workspace: string, isEs: boolean, mode: 'activate'|'send') {
  const url = new URLSearchParams({view:'review',workspaceId:workspace,campaignId:campaign.id});
  const res=await fetch('/api/leads?'+url,{cache:'no-store'});
  if (!res.ok) throw new Error(isEs?'No se pudo verificar el mercado de la campaña.':'Campaign market review unavailable.');
  const {count,countries}=await res.json();
  return reviewConfirmation(count,countries,isEs,mode);
}

function reviewConfirmation(count:number,countryCodes:string[],isEs:boolean,mode:'activate'|'send') {
  const warningText=getMarketReviewWarning(countryCodes,isEs);

  const scopePrefix = isEs
    ? `Destinatarios elegibles en este envío/activación: ${count}. `
    : `Eligible recipients for this action: ${count}. `;

  return {
    count,
    countryCodes,
    confirmOptions: {
      title: isEs ? 'Revisión del mercado pendiente' : 'Market review pending',
      description: `${scopePrefix}${warningText}`,
      confirmLabel:
        mode === 'activate'
          ? isEs
            ? 'Confirmar y activar'
            : 'Confirm and activate'
          : isEs
            ? 'Continuar al envío'
            : 'Continue to send',
      cancelLabel: isEs ? 'Revisar primero' : 'Review first',
      closeLabel: isEs ? 'Cerrar diálogo' : 'Close dialog',
      variant: 'primary' as const,
      initialFocus: 'cancel' as const,
    },
  };
}

export default function MarketReviewNotice({
  countryCodes,
  isEs,
  compact = false,
}: {
  countryCodes: string[];
  isEs: boolean;
  compact?: boolean;
}) {
  const summary = getMarketReviewSummary(countryCodes, isEs);

  if (compact) {
    return (
      <details className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-amber-950">
        <summary className="flex items-center justify-between gap-2 text-xs font-semibold cursor-pointer list-none select-none">
          <span className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-700" aria-hidden="true" />
            <span className="truncate">
              {isEs ? 'Revisión del mercado pendiente' : 'Market review pending'}
            </span>
          </span>
          <span className="text-[11px] font-medium underline shrink-0">
            {isEs ? 'Ver detalle' : 'View details'}
          </span>
        </summary>
        <div className="mt-2.5 pt-2.5 border-t border-amber-200/80 space-y-1.5 text-[11px] leading-relaxed">
          <p className="font-medium">{summary.statusLine}</p>
          {summary.bullets.length > 0 && (
            <ul className="list-disc pl-4 space-y-1">
              {summary.bullets.map((bullet, idx) => (
                <li key={idx}>{bullet}</li>
              ))}
            </ul>
          )}
          <p>{summary.consequencesLine}</p>
          <p className="font-medium">{summary.disclaimerLine}</p>
        </div>
      </details>
    );
  }

  return (
    <CollapsibleNotice
      variant="warning"
      title={isEs ? 'Revisión del mercado pendiente' : 'Market review pending'}
      icon={<AlertTriangle className="h-4 w-4 text-amber-700" aria-hidden="true" />}
      defaultOpen={true}
      collapseLabel={isEs ? 'Ocultar' : 'Hide'}
      expandLabel={isEs ? 'Mostrar' : 'Show'}
    >
      <div className="space-y-1.5 text-[11px] leading-relaxed text-amber-950">
        <p className="font-medium">{summary.statusLine}</p>
        {summary.bullets.length > 0 && (
          <ul className="list-disc pl-4 space-y-1">
            {summary.bullets.map((bullet, idx) => (
              <li key={idx}>{bullet}</li>
            ))}
          </ul>
        )}
        <p>{summary.consequencesLine}</p>
        <p className="font-medium">{summary.disclaimerLine}</p>
      </div>
    </CollapsibleNotice>
  );
}
