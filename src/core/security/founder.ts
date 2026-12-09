export const FOUNDER_EMAIL = 'marcos@vectrasystems.com.ar';

export function isFounderEmail(email?: string | null): boolean {
  return email?.trim().toLowerCase() === FOUNDER_EMAIL;
}
