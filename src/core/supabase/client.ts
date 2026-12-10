import { createClient } from '@supabase/supabase-js';

const schema = process.env.SUPABASE_SCHEMA || 'misender';

function createSchemaClient(url: string, key: string) {
  return createClient(url, key, { db: { schema }, auth: { persistSession: false, autoRefreshToken: false } });
}

type ServerClient = ReturnType<typeof createSchemaClient>;
let clientInstance: ServerClient | null = null;

export function getSupabaseClient(): ServerClient {
  if (clientInstance) return clientInstance;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (process.env.NODE_ENV === 'production' && (!url || !process.env.SUPABASE_SERVICE_ROLE_KEY)) {
    throw new Error('Server database credentials are required');
  }
  if (!url || !key) {
    if (process.env.NODE_ENV !== 'production') {
      console.warn('⚠️ Supabase credentials not found in environment variables. Falling back to placeholder client.');
    }
    return createSchemaClient('https://placeholder.supabase.co', 'placeholder-key');
  }

  clientInstance = createSchemaClient(url, key);
  return clientInstance;
}

export const supabase = new Proxy({} as ServerClient, {
  get(_target, prop) {
    const client = getSupabaseClient();
    const val = Reflect.get(client, prop, client);
    return typeof val === 'function' ? val.bind(client) : val;
  }
});
