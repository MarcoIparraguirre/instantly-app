import { describe, expect, it } from 'vitest';
import { getMarketReviewWarning } from '@/components/MarketReviewNotice';

describe('market review warning', () => {
  it('identifies preliminary official-source coverage for MX, BR, PE and describes conditional risks', () => {
    const warning = getMarketReviewWarning(['MX', 'BR', 'PE'], true);

    expect(warning).toContain('01/12/2026');
    expect(warning).toContain('México, Brasil, Perú');
    expect(warning).toContain('preliminar');
    expect(warning).toContain('podrían incluir');
    expect(warning).toContain('no determina que exista una infracción');
  });

  it('labels preliminary research as not equivalent to local legal validation', () => {
    const warning = getMarketReviewWarning(['AR', 'CO', 'CL'], false);

    expect(warning).toContain('2026-12-01');
    expect(warning).toContain('Argentina, Colombia, Chile');
    expect(warning).toContain('preliminary');
    expect(warning).toContain('not local legal validation');
  });

  it('warns when recipient country is unknown or mixed or empty', () => {
    const unknownWarning = getMarketReviewWarning(['UNKNOWN'], true);
    expect(unknownWarning).toContain('la ubicación del destinatario es desconocida');

    const mixedWarning = getMarketReviewWarning(['AR', 'UNKNOWN'], true);
    expect(mixedWarning).toContain('Argentina');
    expect(mixedWarning).toContain('la ubicación del destinatario es desconocida');

    const emptyWarning = getMarketReviewWarning([], true);
    expect(emptyWarning).toContain('No hay una revisión documentada');
  });
});
