// The ONLY place that creates the browser Supabase client. Publishable key only (SECURITY_MODEL §1.5).
import { createClient } from '@supabase/supabase-js';
import { env } from './env';
import { fetchWithTimeout } from './net';

export const supabase = createClient(env.supabaseUrl || 'http://invalid.local', env.supabaseKey || 'missing-key', {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
    storageKey: 'ros-auth',
  },
  realtime: { params: { eventsPerSecond: 10 } },
  global: { fetch: fetchWithTimeout },   // REST, RPC, Auth and Storage calls time out instead of hanging
});
