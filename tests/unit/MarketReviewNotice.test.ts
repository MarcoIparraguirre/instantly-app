import { describe, expect, it } from 'vitest';
import { getMarketReviewWarning } from '@/components/MarketReviewNotice';

describe('market review warning', () => {
  it('identifies countries whose official sources could not be verified and describes conditional risks', () => {
    const warning = getMarketReviewWarning(['MX', 'BR', 'PE'], true);

    expect(warning).toContain('México, Brasil, Perú');
    expect(warning).toContain('No se pudieron verificar fuentes oficiales vigentes');
    expect(warning).toContain('podrían incluir');
    expect(warning).toContain('no determina que exista una infracción');
  });

  it('labels preliminary research as not equivalent to local legal validation', () => {
    const warning = getMarketReviewWarning(['AR', 'CO', 'CL'], false);

    expect(warning).toContain('Argentina, Colombia, Chile');
    expect(warning).toContain('preliminary');
    expect(warning).toContain('not local legal validation');
  });

  it('warns when recipient country is unknown', () => {
    const warning = getMarketReviewWarning(['UNKNOWN'], true);

    expect(warning).toContain('la ubicación del destinatario es desconocida');
  });
});
