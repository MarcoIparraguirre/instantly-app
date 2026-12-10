import { describe, expect, it } from 'vitest';
import { answerQuestion } from '@/components/landing/assistantAnswers';
import { SAAS_PLANS, TRIAL_DAYS, TRIAL_QUOTA_CAPS } from '@/types';

describe('public landing assistant', () => {
  it('answers a trial question in the language of the question', () => {
    const spanish = answerQuestion('¿Qué incluye la prueba?', 'en');
    expect(spanish.language).toBe('es');
    expect(spanish.text).toContain(`${TRIAL_DAYS} días`);
    expect(spanish.text).toContain(`${TRIAL_QUOTA_CAPS.maxLeads} contactos`);
    const english = answerQuestion('How long is the free trial?', 'es');
    expect(english.language).toBe('en');
    expect(english.text).toContain(`${TRIAL_DAYS} days`);
    expect(english.text).toContain('without a card');
  });

  it('uses workspace limits for advice and follows up on the recommended plan', () => {
    const initial = answerQuestion('Comparar planes', 'es');
    const next = answerQuestion('tres', 'es', initial.topic);
    expect(next.topic).toBe('growth');
    expect(next.text).toContain(`USD ${SAAS_PLANS.growth.monthlyPriceUsd}`);
    expect(answerQuestion('¿Y cuántas casillas?', 'es', next.topic).text).toContain(`${SAAS_PLANS.growth.maxAccounts} casillas`);
    expect(answerQuestion('We have 12 clients', 'en').topic).toBe('unknown');
  });

  it('distinguishes paid features, trial billing and unlimited quotas', () => {
    expect(answerQuestion('Which plan includes the client portal?', 'en').text).toContain('with Agency');
    expect(answerQuestion('¿Me cobran cuando vence la prueba?', 'es').text).toContain('no hay cobro automático');
    expect(answerQuestion('How many mailboxes are included?', 'en').text).toContain('Agency · Unlimited');
  });

  it('offers a human for unsupported questions and direct requests', () => {
    expect(answerQuestion('¿Puedo integrar un ERP propio con Growth?', 'es').topic).toBe('unknown');
    expect(answerQuestion('What are your opening hours?', 'en').text).toContain('WhatsApp');
    expect(answerQuestion('Quiero hablar con una persona', 'es').topic).toBe('human');
  });
});
