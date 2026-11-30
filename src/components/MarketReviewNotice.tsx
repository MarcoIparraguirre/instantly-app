import { AlertTriangle } from 'lucide-react';

const COUNTRY_NAMES: Record<string, { es: string; en: string }> = {
  AR: { es: 'Argentina', en: 'Argentina' },
  BR: { es: 'Brasil', en: 'Brazil' },
  CL: { es: 'Chile', en: 'Chile' },
  CO: { es: 'Colombia', en: 'Colombia' },
  MX: { es: 'México', en: 'Mexico' },
  PE: { es: 'Perú', en: 'Peru' },
};

const UNVERIFIED_COUNTRIES = new Set(['BR', 'MX', 'PE']);
const PRELIMINARY_COUNTRIES = new Set(['AR', 'CL', 'CO']);
const REVIEW_STATUS_DATE = '2026-11-28';

export function getMarketReviewWarning(countryCodes: string[], isEs: boolean): string {
  const countries = Array.from(new Set(countryCodes.map((code) => code.trim().toUpperCase())));
  const unverified = countries
    .filter((code) => UNVERIFIED_COUNTRIES.has(code))
    .map((code) => COUNTRY_NAMES[code][isEs ? 'es' : 'en']);
  const preliminary = countries
    .filter((code) => PRELIMINARY_COUNTRIES.has(code))
    .map((code) => COUNTRY_NAMES[code][isEs ? 'es' : 'en']);
  const unassessed = countries.filter(
    (code) => code === 'OTHER' || code === 'UNKNOWN' || !COUNTRY_NAMES[code]
  );
  const statusMessages: string[] = [];

  if (unverified.length > 0) {
    statusMessages.push(
      isEs
        ? `No se pudieron verificar fuentes oficiales vigentes para ${unverified.join(', ')} en esta revisión.`
        : `Current official sources could not be verified for ${unverified.join(', ')} in this review.`
    );
  }
  if (preliminary.length > 0) {
    statusMessages.push(
      isEs
        ? `La revisión de ${preliminary.join(', ')} es preliminar y no equivale a validación legal local.`
        : `The review for ${preliminary.join(', ')} is preliminary and is not local legal validation.`
    );
  }
  if (unassessed.length > 0 || countries.length === 0) {
    statusMessages.push(
      isEs
        ? 'No hay una revisión documentada para uno o más países o la ubicación del destinatario es desconocida.'
        : 'No documented review is available for one or more countries, or the recipient location is unknown.'
    );
  }

  const reviewDate = isEs ? '28/11/2026' : REVIEW_STATUS_DATE;
  const status = `${isEs ? 'Estado de revisión al' : 'Review status as of'} ${reviewDate}: ${statusMessages.join(' ')}`;
  const consequences = isEs
    ? 'Si se incumplen requisitos aplicables, las consecuencias podrían incluir investigaciones o medidas administrativas, multas, órdenes de cesar contactos o tratamientos, reclamaciones y costos legales o reputacionales. Dependen del país, los hechos, la escala y el rol de cada parte.'
    : "If applicable requirements are violated, consequences could include regulatory inquiries or measures, fines, orders to stop outreach or processing, claims, and legal or reputational costs. Outcomes depend on the country, facts, scale, and each party's role.";
  const disclaimer = isEs
    ? 'Esta advertencia no determina que exista una infracción ni reemplaza el asesoramiento jurídico. Valida localmente el origen y uso de los datos, los avisos, las exclusiones y las reglas de contacto antes de enviar.'
    : 'This warning does not determine that a violation has occurred and is not legal advice. Confirm locally the data source and use, notices, suppression controls, and contact rules before sending.';

  return [status, consequences, disclaimer].filter(Boolean).join(' ');
}

export default function MarketReviewNotice({
  countryCodes,
  isEs,
}: {
  countryCodes: string[];
  isEs: boolean;
}) {
  return (
    <aside
      role="note"
      aria-labelledby="market-review-notice-title"
      className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950"
    >
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
      <div className="space-y-1">
        <h3 id="market-review-notice-title" className="text-xs font-bold">
          {isEs ? 'Revisión del mercado pendiente' : 'Market review pending'}
        </h3>
        <p className="text-[11px] leading-relaxed">
          {getMarketReviewWarning(countryCodes, isEs)}
        </p>
      </div>
    </aside>
  );
}
