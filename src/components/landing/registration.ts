import type { SignUpMetadata, CreateWorkspaceInput } from '@/context/AuthContext';
import type { Workspace } from '@/types';
import type { Choice } from './Signup';
import type { LandingLanguage } from './site';

type RegistrationInput = {
  authenticated: boolean; hasWorkspace: boolean; language: LandingLanguage; choice: Choice;
  fields: { name?: string; company?: string; email?: string; password?: string; clientName?: string };
};
type Dependencies = {
  signUp: (email: string, password: string, metadata?: SignUpMetadata) => Promise<{ error?: string; needsEmailConfirmation?: boolean }>;
  createWorkspace: (input: CreateWorkspaceInput) => Promise<{ workspace?: Workspace; error?: string }>;
};
export function registrationReturnUrl(origin: string, language: LandingLanguage, choice: Choice) {
  const url = new URL('/' + language, origin);
  url.searchParams.set('registro', choice);
  return url.toString();
}
export async function submitLandingRegistration(input: RegistrationInput, dependencies: Dependencies) {
  const { fields, choice, language } = input;
  const es = language === 'es';
  if (!input.authenticated) {
    if (!fields.company?.trim() || !fields.name?.trim()) throw new Error(es ? 'Completa tu nombre y el de tu agencia.' : 'Enter your name and your agency’s name.');
    const result = await dependencies.signUp(fields.email || '', fields.password || '', {
      fullName: fields.name.trim(), company: fields.company.trim(), plan: 'starter',
      landingChoice: choice, landingLanguage: language, deferWorkspace: true,
    });
    if (result.error) throw new Error(result.error);
    return { step: result.needsEmailConfirmation ? 'confirmation' as const : 'client' as const };
  }
  if (!input.hasWorkspace) {
    const clientName = fields.clientName?.trim();
    if (!clientName) throw new Error(es ? 'Escribe el nombre de tu primer cliente.' : 'Enter your first client’s name.');
    const result = await dependencies.createWorkspace({ name: clientName, clientName, plan: 'starter' });
    if (!result.workspace) throw new Error(result.error || (es ? 'No se pudo crear tu espacio.' : 'Could not create your workspace.'));
  }
  return { step: 'ready' as const, destination: choice === 'trial' ? '/app' : '/app?tab=billing#plan-' + choice };
}
