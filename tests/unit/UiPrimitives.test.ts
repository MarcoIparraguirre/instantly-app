import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import fs from 'fs';
import path from 'path';

import ButtonDefault, { Button } from '@/components/ui/Button';
import BadgeDefault, { Badge } from '@/components/ui/Badge';
import InputDefault, { Input, Select } from '@/components/ui/Input';
import PageHeaderDefault, { PageHeader } from '@/components/ui/PageHeader';
import MetricStripDefault, { MetricStrip } from '@/components/ui/MetricStrip';
import { CollapsibleNotice, DismissibleBanner } from '@/components/ui/Notice';
import { translations } from '@/i18n/translations';

const FORBIDDEN_PATTERNS = [
  'bg-gradient-',
  'shadow-xl',
  'shadow-2xl',
  'backdrop-blur',
  'animate-bounce',
  'animate-pulse',
  'animate-in',
  '#D5ECD4',
  '#C3DAC3',
  '#A1B0AB',
  '#5C6F68',
  '#F4F7F5',
  '#EEF3F0',
  '#DCE3DF',
  'emerald-',
] as const;

function readWorkspaceFile(relativePath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relativePath), 'utf-8');
}

describe('R1: Sendípides Flat UI Primitives', () => {
  describe('Button', () => {
    it('exports named and default Button with default type="button"', () => {
      expect(Button).toBe(ButtonDefault);
      const html = renderToStaticMarkup(React.createElement(Button, null, 'Guardar'));
      expect(html).toContain('<button');
      expect(html).toContain('type="button"');
      expect(html).toContain('Guardar');
    });

    it('renders all semantic variants and sizes accurately', () => {
      const primaryHtml = renderToStaticMarkup(
        React.createElement(Button, { variant: 'primary', size: 'lg' }, 'Crear')
      );
      const darkHtml = renderToStaticMarkup(
        React.createElement(Button, { variant: 'dark' }, 'Oscuro')
      );
      const secondaryHtml = renderToStaticMarkup(
        React.createElement(Button, { variant: 'secondary', size: 'sm' }, 'Secundario')
      );
      const tintedHtml = renderToStaticMarkup(
        React.createElement(Button, { variant: 'tinted' }, 'Tintado')
      );
      const ghostHtml = renderToStaticMarkup(
        React.createElement(Button, { variant: 'ghost' }, 'Fantasma')
      );
      const dangerHtml = renderToStaticMarkup(
        React.createElement(Button, { variant: 'danger', type: 'submit' }, 'Eliminar')
      );

      expect(primaryHtml).toContain('bg-[#0D9E59]');
      expect(primaryHtml).toContain('min-h-[44px]');
      expect(darkHtml).toContain('bg-[#14213D]');
      expect(secondaryHtml).toContain('bg-[#ECF2EF]');
      expect(secondaryHtml).toContain('border-[#D6E2DC]');
      expect(tintedHtml).toContain('bg-[#E6F6EE]');
      expect(tintedHtml).toContain('text-[#143326]');
      expect(ghostHtml).toContain('bg-transparent');
      expect(dangerHtml).toContain('bg-rose-600');
      expect(dangerHtml).toContain('type="submit"');
    });

    it('enforces disabled and aria-busy attributes for loading and disabled states', () => {
      const loadingHtml = renderToStaticMarkup(
        React.createElement(Button, { loading: true }, 'Enviando...')
      );
      const disabledHtml = renderToStaticMarkup(
        React.createElement(Button, { disabled: true }, 'Bloqueado')
      );

      expect(loadingHtml).toContain('disabled=""');
      expect(loadingHtml).toContain('aria-busy="true"');
      expect(disabledHtml).toContain('disabled=""');
      expect(disabledHtml).not.toContain('aria-busy="true"');
    });
  });

  describe('Badge', () => {
    it('exports named and default Badge and renders semantic variants', () => {
      expect(Badge).toBe(BadgeDefault);

      const neutral = renderToStaticMarkup(React.createElement(Badge, null, 'Borrador'));
      const success = renderToStaticMarkup(
        React.createElement(Badge, { variant: 'success' }, 'Activo')
      );
      const warning = renderToStaticMarkup(
        React.createElement(Badge, { variant: 'warning' }, 'Pausado')
      );
      const danger = renderToStaticMarkup(
        React.createElement(Badge, { variant: 'danger' }, 'Rebotado')
      );
      const dark = renderToStaticMarkup(
        React.createElement(Badge, { variant: 'dark' }, 'Pro')
      );
      const accent = renderToStaticMarkup(
        React.createElement(Badge, { variant: 'accent' }, 'SPF')
      );

      expect(neutral).toContain('bg-[#ECF2EF]');
      expect(success).toContain('bg-[#E6F6EE]');
      expect(success).toContain('text-[#143326]');
      expect(warning).toContain('bg-amber-50');
      expect(danger).toContain('bg-rose-50');
      expect(dark).toContain('bg-[#14213D]');
      expect(accent).toContain('bg-[#143326]');
      expect(accent).toContain('text-[#5EE8A5]');
    });

    it('supports mono tabular numerals and optional solid status dot', () => {
      const withMonoAndDot = renderToStaticMarkup(
        React.createElement(
          Badge,
          { variant: 'success', mono: true, dotClassName: 'bg-[#0D9E59]' },
          '98.4%'
        )
      );
      const withoutDot = renderToStaticMarkup(
        React.createElement(Badge, { variant: 'neutral' }, 'Sin punto')
      );

      expect(withMonoAndDot).toContain('font-mono');
      expect(withMonoAndDot).toContain('tabular-nums');
      expect(withMonoAndDot).toContain('aria-hidden="true"');
      expect(withMonoAndDot).toContain('bg-[#0D9E59]');
      expect(withMonoAndDot).toContain('rounded-full');
      expect(withoutDot).not.toContain('aria-hidden="true"');
    });
  });

  describe('Input & Select', () => {
    it('exports Input and Select from Input.tsx with explicit and auto-generated label association', () => {
      expect(Input).toBe(InputDefault);
      expect(typeof Select).toBe('function');

      const explicitInput = renderToStaticMarkup(
        React.createElement(Input, { id: 'smtp-host', label: 'Servidor SMTP' })
      );
      expect(explicitInput).toContain('<label for="smtp-host"');
      expect(explicitInput).toContain('<input id="smtp-host"');

      const autoInput = renderToStaticMarkup(
        React.createElement(Input, { label: 'Correo remitente' })
      );
      const labelForMatch = autoInput.match(/<label for="([^"]+)"/);
      const inputIdMatch = autoInput.match(/<input id="([^"]+)"/);
      expect(labelForMatch?.[1]).toBeTruthy();
      expect(inputIdMatch?.[1]).toBe(labelForMatch?.[1]);

      const selectHtml = renderToStaticMarkup(
        React.createElement(
          Select,
          { id: 'provider-select', label: 'Proveedor', mono: true },
          React.createElement('option', { value: 'smtp' }, 'SMTP')
        )
      );
      expect(selectHtml).toContain('<label for="provider-select"');
      expect(selectHtml).toContain('<select id="provider-select"');
      expect(selectHtml).toContain('font-mono');
      expect(selectHtml).toContain('tabular-nums');
      expect(selectHtml).toContain('<option value="smtp">SMTP</option>');
    });

    it('renders leftIcon with pl-9 padding and wires error / hint accessibility attributes', () => {
      const iconInput = renderToStaticMarkup(
        React.createElement(Input, {
          id: 'search-leads',
          leftIcon: React.createElement('svg', { 'data-testid': 'search-icon' }),
          placeholder: 'Buscar...',
        })
      );
      expect(iconInput).toContain('data-testid="search-icon"');
      expect(iconInput).toContain('pl-9');

      const errorInput = renderToStaticMarkup(
        React.createElement(Input, {
          id: 'domain-input',
          label: 'Dominio',
          error: 'Dominio inválido',
          hint: 'Esta ayuda no debe mostrarse cuando hay error',
          mono: true,
        })
      );
      expect(errorInput).toContain('aria-invalid="true"');
      expect(errorInput).toContain('aria-describedby="domain-input-error"');
      expect(errorInput).toContain('id="domain-input-error"');
      expect(errorInput).toContain('Dominio inválido');
      expect(errorInput).not.toContain('Esta ayuda no debe mostrarse');
      expect(errorInput).toContain('font-mono');
      expect(errorInput).toContain('tabular-nums');

      const hintSelect = renderToStaticMarkup(
        React.createElement(
          Select,
          { id: 'region-select', hint: 'Usá región cercana' },
          React.createElement('option', { value: 'sa' }, 'Sudamérica')
        )
      );
      expect(hintSelect).not.toContain('aria-invalid="true"');
      expect(hintSelect).toContain('aria-describedby="region-select-hint"');
      expect(hintSelect).toContain('id="region-select-hint"');
      expect(hintSelect).toContain('Usá región cercana');

      const errorSelect = renderToStaticMarkup(
        React.createElement(
          Select,
          { id: 'status-select', error: 'Campo obligatorio' },
          React.createElement('option', { value: '' }, 'Elegir')
        )
      );
      expect(errorSelect).toContain('aria-invalid="true"');
      expect(errorSelect).toContain('aria-describedby="status-select-error"');
      expect(errorSelect).toContain('id="status-select-error"');
      expect(errorSelect).toContain('Campo obligatorio');
    });
  });

  describe('PageHeader', () => {
    it('exports named and default PageHeader and renders title, subtitle, eyebrow, badge, and actions', () => {
      expect(PageHeader).toBe(PageHeaderDefault);

      const fullHtml = renderToStaticMarkup(
        React.createElement(PageHeader, {
          eyebrow: 'Entregabilidad',
          title: 'Cuentas de Envío',
          subtitle: 'Configurá buzones SMTP, DNS y warmup.',
          badge: React.createElement(Badge, { variant: 'success' }, '12 activas'),
          actions: React.createElement(Button, { variant: 'primary' }, 'Agregar cuenta'),
        })
      );

      expect(fullHtml).toContain('<header');
      expect(fullHtml).toContain('Entregabilidad');
      expect(fullHtml).toContain('<h1');
      expect(fullHtml).toContain('Cuentas de Envío');
      expect(fullHtml).toContain('Configurá buzones SMTP, DNS y warmup.');
      expect(fullHtml).toContain('12 activas');
      expect(fullHtml).toContain('Agregar cuenta');

      const minimalHtml = renderToStaticMarkup(
        React.createElement(PageHeader, { title: 'Campañas' })
      );
      expect(minimalHtml).toContain('Campañas');
      expect(minimalHtml).not.toContain('<button');
    });
  });

  describe('MetricStrip', () => {
    it('exports named and default MetricStrip with flat divide-x layout, font-mono tabular-nums, and interactive vs static items', () => {
      expect(MetricStrip).toBe(MetricStripDefault);

      const onFilter = vi.fn();
      const html = renderToStaticMarkup(
        React.createElement(MetricStrip, {
          items: [
            {
              id: 'sent',
              label: 'Enviados',
              value: '1,240',
              sublabel: 'últimos 7 días',
              tone: 'default',
            },
            {
              id: 'active',
              label: 'Activas',
              value: 14,
              tone: 'positive',
              active: true,
              onClick: onFilter,
            },
            {
              id: 'paused',
              label: 'Pausadas',
              value: 2,
              tone: 'warning',
              active: false,
              onClick: onFilter,
            },
            {
              id: 'bounced',
              label: 'Rebotes',
              value: '0.4%',
              tone: 'danger',
            },
          ],
        })
      );

      expect(html).toContain('divide-x');
      expect(html).toContain('border-[#D6E2DC]');
      expect(html).toContain('bg-white');
      expect(html).toContain('font-mono');
      expect(html).toContain('tabular-nums');
      expect(html).toContain('1,240');
      expect(html).toContain('últimos 7 días');
      expect(html).toContain('text-[#143326]');
      expect(html).toContain('text-amber-800');
      expect(html).toContain('text-rose-700');

      // Interactive items render as <button type="button"> with aria-pressed; static items render as <div>
      const buttonMatches = html.match(/<button\b/g) ?? [];
      expect(buttonMatches).toHaveLength(2);
      expect(html).toContain('aria-pressed="true"');
      expect(html).toContain('aria-pressed="false"');
      expect(html).toContain('<div class="px-4 py-3 flex flex-col justify-center min-w-0">');
    });
  });

  describe('Primitive Source Hygiene', () => {
    const primitiveFiles = [
      'src/components/ui/Button.tsx',
      'src/components/ui/Badge.tsx',
      'src/components/ui/Input.tsx',
      'src/components/ui/PageHeader.tsx',
      'src/components/ui/MetricStrip.tsx',
    ];

    it.each(primitiveFiles)(
      '%s contains no gradients, diffuse shadows, backdrop-blur, banned animations, or legacy tokens',
      (filePath) => {
        const source = readWorkspaceFile(filePath);
        for (const forbidden of FORBIDDEN_PATTERNS) {
          expect(source, `${filePath} must not contain "${forbidden}"`).not.toContain(forbidden);
        }
      }
    );
  });
});

describe('R2 & R4: Unified Console & Design Consistency Invariants', () => {
  it('verifies the 4 Simple/Pro mode files were removed from the workspace', () => {
    const removedFiles = [
      'src/components/simple/SimpleAccountsView.tsx',
      'src/components/simple/SimpleCampaignView.tsx',
      'src/components/ModeSelectionModal.tsx',
      'src/context/ViewModeContext.tsx',
    ];

    for (const relPath of removedFiles) {
      const fullPath = path.resolve(process.cwd(), relPath);
      expect(fs.existsSync(fullPath), `${relPath} should be deleted`).toBe(false);
    }
  });

  it('verifies core shell files contain zero references to removed Simple/Pro mode symbols', () => {
    const shellFiles = [
      'src/app/providers.tsx',
      'src/app/app/page.tsx',
      'src/components/Sidebar.tsx',
      'src/components/Topbar.tsx',
      'src/components/GuidedTourModal.tsx',
    ];
    const forbiddenSymbols = [
      'ViewModeContext',
      'useViewMode',
      'ModeSelectionModal',
      'SimpleAccountsView',
      'SimpleCampaignView',
    ];

    for (const relPath of shellFiles) {
      const code = readWorkspaceFile(relPath);
      for (const symbol of forbiddenSymbols) {
        expect(code, `${relPath} must not reference ${symbol}`).not.toContain(symbol);
      }
    }
  });

  it('verifies R4 updates across unsubscribe route, landing/login attribution, translations, and design docs', () => {
    const unsubscribeCode = readWorkspaceFile('src/app/api/track/unsubscribe/route.ts');
    for (const token of ['#F5F8F6', '#FFFFFF', '#D6E2DC', '#14213D', '#143326', '#475D54', '#0D9E59', 'sendípides']) {
      expect(unsubscribeCode).toContain(token);
    }
    for (const forbidden of FORBIDDEN_PATTERNS) {
      expect(unsubscribeCode).not.toContain(forbidden);
    }

    const landingCode = readWorkspaceFile('src/app/[lang]/page.tsx');
    const loginCode = readWorkspaceFile('src/components/LoginGateView.tsx');
    expect(landingCode).toContain('Vectra Systems');
    expect(loginCode).toContain('Vectra Systems');
    expect(landingCode).not.toContain('MiSender');
    expect(loginCode).not.toContain('MiSender');

    expect(translations.en.accounts.warmupRescue.endsWith(':')).toBe(false);
    expect(translations.es.accounts.warmupRescue.endsWith(':')).toBe(false);

    const designDoc = readWorkspaceFile('DESIGN.md');
    const rulesDoc = readWorkspaceFile('.agents/rules/sendipides-design.md');
    expect(designDoc).toContain('MetricStrip');
    expect(designDoc).toContain('h-12');
    expect(rulesDoc).toContain('MetricStrip');
    expect(rulesDoc).toContain('h-12');
  });

  describe('Notice primitives & UI hygiene', () => {
    it('renders DismissibleBanner across semantic variants with accessible close button', () => {
      const variants = ['info', 'success', 'warning', 'error'] as const;
      for (const variant of variants) {
        const html = renderToStaticMarkup(
          React.createElement(
            DismissibleBanner,
            { variant, onDismiss: vi.fn(), closeLabel: 'Cerrar aviso test' },
            `Mensaje ${variant}`
          )
        );
        expect(html).toContain(`Mensaje ${variant}`);
        expect(html).toContain('aria-label="Cerrar aviso test"');
        for (const forbidden of FORBIDDEN_PATTERNS) {
          expect(html).not.toContain(forbidden);
        }
      }
    });

    it('renders CollapsibleNotice exposed by default and collapsed when defaultOpen=false', () => {
      const openHtml = renderToStaticMarkup(
        React.createElement(
          CollapsibleNotice,
          { title: 'Aviso visible', defaultOpen: true },
          'Contenido informativo'
        )
      );
      expect(openHtml).toContain('aria-expanded="true"');
      expect(openHtml).toContain('Contenido informativo');

      const collapsedHtml = renderToStaticMarkup(
        React.createElement(
          CollapsibleNotice,
          { title: 'Aviso oculto', defaultOpen: false },
          'Detalle colapsado'
        )
      );
      expect(collapsedHtml).toContain('aria-expanded="false"');
      expect(collapsedHtml).not.toContain('Detalle colapsado');
    });

    it('enforces removal of decorative Sparkles, Cmd+K pill, and redundant billing conversion text', () => {
      const topbarCode = readWorkspaceFile('src/components/Topbar.tsx');
      expect(topbarCode).not.toContain('Sparkles');
      expect(topbarCode).not.toContain('>⌘K<');
      expect(topbarCode).not.toContain('⌘K');

      const billingCode = readWorkspaceFile('src/components/BillingView.tsx');
      expect(billingCode).not.toContain('Sparkles');
      expect(billingCode).not.toContain('Conversión exacta');
      expect(billingCode).not.toContain('Exact charge');

      const authModalCode = readWorkspaceFile('src/components/AuthModal.tsx');
      expect(authModalCode).not.toContain('Sparkles');

      const noticeCode = readWorkspaceFile('src/components/ui/Notice.tsx');
      for (const forbidden of FORBIDDEN_PATTERNS) {
        expect(noticeCode).not.toContain(forbidden);
      }
    });
  });
});
