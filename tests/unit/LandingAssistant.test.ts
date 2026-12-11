import { describe, expect, it } from 'vitest';
import { answerQuestion } from '@/components/landing/assistantAnswers';
import { replyDelay } from '@/components/landing/assistantTiming';
import { SAAS_PLANS, TRIAL_DAYS, TRIAL_QUOTA_CAPS } from '@/types';

describe('public landing assistant', () => {
  it('answers the pesos follow-up instead of repeating trial activation', () => {
    const trial = answerQuestion('Cómo funciona la prueba', 'es');
    const billing = answerQuestion('¿Qué pasa después?', 'es', trial);
    const pesos = answerQuestion('si lo activo, se puede pagar en pesos?', 'es', billing);
    expect(pesos.topic).toBe('billing');
    expect(pesos.text).toContain('pesos argentinos (ARS)');
    expect(pesos.text).toContain('Mercado Pago');
    expect(pesos.text).toContain('tipo de cambio');
    expect(pesos.text).not.toBe(billing.text);
    expect(pesos.text).not.toContain('días sin tarjeta');
  });

  it.each(['¿Y en ARS?', '¿Aceptan MercadoPago?', '¿Puedo pagar Starter en pesos?', '¿En qué moneda cobran?'])(
    'recognizes payment currency in %s', question => {
      expect(answerQuestion(question, 'es').text).toContain('pesos argentinos (ARS)');
    });

  it('supports English currency questions and specific exchange-rate follow-ups', () => {
    const payment = answerQuestion('Can I pay in Argentine pesos?', 'es');
    expect(payment.language).toBe('en');
    expect(payment.text).toContain('Argentine pesos (ARS)');
    const rate = answerQuestion('What exchange rate is used?', 'en', payment);
    expect(rate.text).toContain('rate available at that time');
    expect(rate.text).not.toBe(payment.text);
    expect(answerQuestion('¿Qué cotización usan?', 'es').text).toContain('cotización disponible');
  });

  it('distinguishes payment methods, activation, and unsupported payment questions', () => {
    const methods = answerQuestion('¿Cómo puedo pagar?', 'es');
    expect(methods.text).toContain('medios de pago habilitados');
    const activation = answerQuestion('¿Cómo activo el plan?', 'es', methods);
    expect(activation.text).toContain('al confirmarse el pago');
    expect(activation.text).not.toBe(methods.text);
    for (const question of ['¿Puedo pagar en euros?', '¿Puedo pagar en cuotas?', '¿Puedo pagar con PayPal?', '¿Puedo pagar en pesos chilenos?', '¿Hay descuentos para estudiantes?', '¿Puedo pagar con cheques?', '¿Qué certificados de seguridad tiene el checkout?']) {
      const unsupported = answerQuestion(question, 'es', activation);
      expect(unsupported.topic).toBe('unknown');
      expect(unsupported.text).not.toBe(activation.text);
    }
  });

  it('scales typing time with reply length while keeping waits bounded', () => {
    expect(replyDelay('a'.repeat(100))).toBe(1800);
    expect(replyDelay('a'.repeat(200))).toBe(3600);
    expect(replyDelay('Hola')).toBe(900);
    expect(replyDelay('a'.repeat(2000))).toBe(6500);
  });
  it('answers the exact screenshot conversation with definitions and eligibility', () => {
    const trial = answerQuestion('Cómo funciona la prueba', 'es');
    const credits = answerQuestion('créditos de qué?', 'es', trial);
    expect(credits.topic).toBe('credits');
    expect(credits.text).toContain('verificar direcciones de email');
    expect(credits.text).toContain('1 crédito');
    expect(credits.text).not.toContain('La prueba dura');
    const team = answerQuestion('tengo 3 usuarios en mi agencia, puedo usar el plan gratis?', 'es', credits);
    expect(team.text).toMatch(/^No,/);
    expect(team.text).toContain('1 usuario');
    expect(team.text).toContain('Growth');
    expect(team.text).toContain('USD 79/mes');
  });

  it.each(['tres usuarios', '3 personas', 'somos tres en el equipo'])('checks team size for %s without routing to human support', question => {
    const response = answerQuestion(`${question}, ¿podemos usar la prueba?`, 'es');
    expect(response.topic).toBe('growth');
    expect(response.text).toMatch(/^No,/);
  });

  it('preserves a named plan across a credit-definition follow-up', () => {
    const growth = answerQuestion('Qué incluye Growth?', 'es');
    const meaning = answerQuestion('¿Créditos de qué?', 'es', growth);
    const quantity = answerQuestion('¿Y cuántos créditos incluye?', 'es', meaning);
    expect(quantity.topic).toBe('growth');
    expect(quantity.text).toContain(SAAS_PLANS.growth.credits.toLocaleString('es-AR'));
    expect(quantity.text).not.toContain('La prueba dura');
  });

  it('checks all requested limits together rather than recommending by client count alone', () => {
    const response = answerQuestion('Tengo 3 usuarios y 4 clientes, ¿me sirve gratis?', 'es');
    expect(response.topic).toBe('growth');
    expect(response.text).toMatch(/^No,/);
    expect(response.text).toContain('un espacio por cliente');
    const followup = answerQuestion('¿y 15 casillas?', 'es', response);
    expect(followup.topic).toBe('growth');
    expect(followup.context?.requirements).toMatchObject({ maxSeats: 3, maxWorkspaces: 4, maxAccounts: 15 });
  });

  it('uses the last requested resource for numeric follow-ups, not always clients', () => {
    const users = answerQuestion('Cuántos usuarios permite la prueba?', 'es');
    expect(users.text).toContain('1 usuario');
    const three = answerQuestion('¿y para tres?', 'es', users);
    expect(three.topic).toBe('growth');
    expect(three.context?.requirements?.maxSeats).toBe(3);
    expect(three.context?.requirements?.maxWorkspaces).toBeUndefined();
  });

  it('supports a fitting trial and clearly describes its duration', () => {
    const response = answerQuestion('Tengo 1 usuario y 2 casillas, ¿puedo usar la prueba?', 'es');
    expect(response.topic).toBe('trial');
    expect(response.text).toMatch(/^Sí,/);
    expect(response.text).toContain(`${TRIAL_DAYS} días`);
  });

  it('answers the same needs in English without confusing my agency with the Agency plan', () => {
    const response = answerQuestion('I have 3 users in my agency. Can I use the free trial?', 'en');
    expect(response.language).toBe('en');
    expect(response.topic).toBe('growth');
    expect(response.text).toMatch(/^No,/);
    expect(response.text).toContain('1 user');
    expect(answerQuestion('What are credits for?', 'en', response).text).toContain('Each requested verification uses 1 credit');
  });

  it('checks named paid plans against their real seat limits', () => {
    expect(answerQuestion('¿Puedo usar Starter con 3 usuarios?', 'es').text).toMatch(/^No,/);
    expect(answerQuestion('¿Puedo usar Growth con 3 usuarios?', 'es').text).toMatch(/^Sí,/);
    expect(answerQuestion('¿Puedo usar Growth con 4 usuarios?', 'es').topic).toBe('agency');
    expect(answerQuestion('Necesito 1200 usuarios', 'es').topic).toBe('agency');
  });

  it('distinguishes the Agency plan from a visitor describing their agency', () => {
    expect(answerQuestion('Qué incluye Agency?', 'es').text).toContain('USD 149');
    expect(answerQuestion('What does the Agency plan include?', 'en').topic).toBe('agency');
    expect(answerQuestion('My agency has 3 users', 'en').topic).toBe('growth');
  });

  it('answers credit quantities even when their name includes verification', () => {
    expect(answerQuestion('Cuántos créditos de verificación incluye Growth?', 'es').text).toContain('5.000');
    expect(answerQuestion('Necesito 3000 créditos de verificación', 'es').topic).toBe('growth');
  });

  it('keeps team requirements when asking whether the free option is enough', () => {
    const needs = answerQuestion('Tengo 3 usuarios', 'es');
    const free = answerQuestion('¿y gratis?', 'es', needs);
    expect(free.text).toMatch(/^No,/);
    expect(free.text).toContain('1 usuario');
    expect(free.context?.requirements?.maxSeats).toBe(3);
  });

  it('handles short follow-ups about credits and their balance', () => {
    const trial = answerQuestion('Cómo funciona la prueba', 'es');
    const credits = answerQuestion('créditos de qué?', 'es', trial);
    const quantity = answerQuestion('¿Y cuántos tengo?', 'es', credits);
    expect(quantity.text).toContain('200 créditos de verificación');
    expect(answerQuestion('¿Y para qué sirven?', 'es', quantity).text).toContain('verificar direcciones');
    expect(answerQuestion('¿Qué pasa si se agotan los créditos?', 'es', quantity).text).toContain('no puedes solicitar más verificaciones');
  });

  it('keeps the conversation language for a short follow-up', () => {
    const english = answerQuestion('How many users can use the free trial?', 'es');
    const followup = answerQuestion('3', 'es', english);
    expect(followup.language).toBe('en');
    expect(followup.text).toMatch(/^No,/);
  });
  it('explains analytics without promising confirmed reading or complete historical recovery', () => {
    const spanish = answerQuestion('¿Qué métricas puedo ver?', 'es');
    expect(spanish.topic).toBe('analytics');
    expect(spanish.text).toContain('contactos alcanzados');
    expect(spanish.text).toContain('puede ser parcial');
    const english = answerQuestion('What analytics and date filters are available?', 'en');
    expect(english.text).toContain('not confirmation of reading');
    expect(english.text).toContain('daily, weekly or monthly');
  });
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
    expect(answerQuestion('We have 12 clients', 'en').topic).toBe('agency');
    expect(answerQuestion('We have 20 clients', 'en').topic).toBe('unknown');
  });

  it('distinguishes paid features, trial billing and unlimited quotas', () => {
    expect(answerQuestion('Which plan includes the client portal?', 'en').text).toContain('with Growth and Agency');
    expect(answerQuestion('¿Me cobran cuando vence la prueba?', 'es').text).toContain('no hay cobro automático');
    expect(answerQuestion('How many mailboxes are included?', 'en').text).toContain('Agency · 50');
    expect(answerQuestion('How many users are included?', 'en').text).toContain('Agency · Unlimited');
  });

  it('supports 2 workspaces in the free trial and answers own-mailbox, DNS, and guided demo questions', () => {
    const trialEs = answerQuestion('¿Qué incluye la prueba?', 'es');
    expect(trialEs.text).toContain('2 espacios');
    const trialEn = answerQuestion('What does the free trial include?', 'en');
    expect(trialEn.text).toContain('2 workspaces');

    const twoClients = answerQuestion('Tengo 2 clientes, ¿puedo usar la prueba?', 'es', trialEs);
    expect(twoClients.topic).toBe('trial');
    expect(twoClients.text).toMatch(/^Sí,/);

    const mailboxesEs = answerQuestion('¿Sendípides provee las casillas o conecto las mías?', 'es');
    expect(mailboxesEs.topic).toBe('overview');
    expect(mailboxesEs.text).toContain('propias cuentas');
    expect(mailboxesEs.text).toContain('SPF, DKIM y DMARC');

    const mailboxesEn = answerQuestion('Do I connect my own SMTP or Google Workspace mailboxes?', 'en');
    expect(mailboxesEn.topic).toBe('overview');
    expect(mailboxesEn.text).toContain('own mailboxes');
    expect(mailboxesEn.text).toContain('SPF, DKIM, and DMARC');

    // Ensure quota queries with numbers or quantities are not hijacked by the own-mailbox explanation
    expect(answerQuestion('Tengo 2 casillas SMTP, ¿me sirve la prueba?', 'es', trialEs).topic).toBe('trial');
    expect(answerQuestion('How many mailboxes are included?', 'en').text).toContain('Agency · 50');

    const demoEs = answerQuestion('¿Puedo agendar una demo o ayuda para configurar DNS?', 'es');
    expect(demoEs.topic).toBe('human');
    expect(demoEs.text).toContain('WhatsApp');

    const demoEn = answerQuestion('Can I book a 15-minute demo call?', 'en');
    expect(demoEn.topic).toBe('human');
    expect(demoEn.text).toContain('WhatsApp');
  });

  it('uses consistent Spanish tuteo without Argentine voseo across sample replies', () => {
    const questions = [
      'Hola',
      '¿Qué incluye la prueba?',
      'Comparar planes',
      '¿Aceptan MercadoPago?',
      '¿Qué cotización usan?',
      '¿Cómo puedo pagar?',
      '¿Qué métricas puedo ver?',
      '¿Sendípides provee las casillas?',
      '¿Puedo agendar una demo?',
      'Quiero hablar con una persona',
      '¿Puedo integrar un ERP propio?',
    ];
    for (const question of questions) {
      const reply = answerQuestion(question, 'es');
      expect(reply.text).not.toMatch(/\b(podés|tenés|elegí|creás|revisá|trabajás|usás|necesitás|probá|escribí|vos)\b/i);
    }
  });

  it('offers a human for unsupported questions and direct requests', () => {
    expect(answerQuestion('¿Puedo integrar un ERP propio con Growth?', 'es').topic).toBe('unknown');
    expect(answerQuestion('What are your opening hours?', 'en').text).toContain('WhatsApp');
    expect(answerQuestion('Quiero hablar con una persona', 'es').topic).toBe('human');
  });
});
