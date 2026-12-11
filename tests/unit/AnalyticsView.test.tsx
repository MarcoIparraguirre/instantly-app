import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { aggregateAnalytics, type AnalyticsReport } from '@/core/services/analytics';
import type { SenderAccount } from '@/types';
import fs from 'node:fs';
import path from 'node:path';

const mocks = vi.hoisted(() => ({ report: vi.fn(), language: 'es' as 'es' | 'en' }));
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ currentWorkspace: { id: 'w' }, user: { role: 'viewer' } }) }));
vi.mock('@/context/LanguageContext', () => ({ useLanguage: () => ({ language: mocks.language }) }));
vi.mock('@/context/FeedbackContext', () => ({ useFeedback: () => ({ showToast: vi.fn() }) }));
vi.mock('@/components/useAnalyticsReport', () => ({ useAnalyticsReport: mocks.report }));
import AnalyticsView from '@/components/AnalyticsView';

const sample: AnalyticsReport = aggregateAnalytics([
  { campaign_id: 'c', lead_id: 'a', workspace_id: 'w', kind: 'sent', event_key: '1', occurred_at: '2026-12-01T12:00:00Z' },
  { campaign_id: 'c', lead_id: 'a', workspace_id: 'w', kind: 'sent', event_key: '2', occurred_at: '2026-12-02T12:00:00Z' },
  { campaign_id: 'c', lead_id: 'a', workspace_id: 'w', kind: 'opened', event_key: 'unique', occurred_at: '2026-12-01T13:00:00Z' },
  { campaign_id: 'c', lead_id: 'a', workspace_id: 'w', kind: 'replied', event_key: 'unique', occurred_at: '2026-12-03T12:00:00Z' },
], { workspaceId: 'w', timezone: 'UTC', from: '2026-12-01', to: '2026-12-07', bucket: 'day' }, '2026-12-01T00:00:00Z');
const accounts = [{ id: 'box', email: 'equipo@example.test', dailyLimit: 30, sentToday: 0 }] as SenderAccount[];
const render = () => renderToStaticMarkup(<AnalyticsView campaign={null} leadCounts={[]} accounts={accounts}/>);
describe('Analytics report UI', () => {
  beforeEach(() => { mocks.language = 'es'; mocks.report.mockReturnValue({ data: sample, error: false, loading: false }); });
  it('renders distinct units, accessible chart data, date controls and unknown health', () => {
    const html = render();
    for (const label of ['Mensajes enviados', 'Contactos alcanzados', 'Aperturas únicas', 'Clics únicos', 'Evolución histórica', 'Ver datos del gráfico', 'Sin datos', 'type="date"', 'role="img"']) expect(html).toContain(label);
    expect(html).not.toContain('98%');
    expect(html).not.toContain('Sincronizar y actualizar'); // Viewer cannot initiate mailbox sync.
    // Optional, disposable visual-review artifact using the actual production CSS.
    if (process.env.ANALYTICS_PREVIEW_DIR) {
      const dir = process.env.ANALYTICS_PREVIEW_DIR;
      fs.mkdirSync(dir, { recursive: true });
      const css = fs.readdirSync('.next/static/chunks').filter(name => name.endsWith('.css'));
      fs.cpSync('.next/static', path.join(dir, '_next/static'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' + css.map(name => `<link rel="stylesheet" href="/_next/static/chunks/${name}">`).join('') + `<body class="font-sans"><main style="max-width:1280px;margin:auto">${html}</main></body></html>`);
    }
  });
  it('renders English definitions', () => {
    mocks.language = 'en';
    expect(render()).toContain('Contacts reached');
    expect(render()).toContain('View chart data');
  });
  it('shows errors instead of fake zero totals', () => {
    mocks.report.mockReturnValue({ data: undefined, error: true, loading: false });
    const html = render();
    expect(html).toContain('No pudimos cargar las métricas');
    expect(html).not.toContain('Tasas sobre contactos');
  });
});
