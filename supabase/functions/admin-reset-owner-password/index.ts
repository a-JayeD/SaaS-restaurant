// Supabase Edge Function entrypoint. Logic lives in ../_shared/handlers.ts (shared with the local emulator).
import { serve } from '../_shared/core.ts';
import { adminResetOwnerPassword } from '../_shared/handlers.ts';

Deno.serve(serve(adminResetOwnerPassword));
