// Public, build-time configuration. Only publishable values may appear here (never a service/secret key).
const read = (k: string): string => ((import.meta.env as Record<string, string | undefined>)[k] ?? '').trim();

export const env = {
  supabaseUrl: read('VITE_SUPABASE_URL').replace(/\/$/, ''),
  supabaseKey: read('VITE_SUPABASE_PUBLISHABLE_KEY'),
  appOrigin: (read('VITE_APP_ORIGIN') || (typeof window !== 'undefined' ? window.location.origin : '')).replace(/\/$/, ''),
  identifierDomain: read('VITE_AUTH_IDENTIFIER_DOMAIN'),
  supportPhone: read('VITE_SUPPORT_PHONE'),
  isDemo: read('VITE_DEMO_MODE') === 'true',
};

export const configProblems: string[] = [
  !env.supabaseUrl && 'VITE_SUPABASE_URL',
  !env.supabaseKey && 'VITE_SUPABASE_PUBLISHABLE_KEY',
  !env.identifierDomain && 'VITE_AUTH_IDENTIFIER_DOMAIN',
].filter(Boolean) as string[];

export function publicMenuUrl(menuCode: string): string {
  return `${env.appOrigin}/m/${menuCode}`;
}
