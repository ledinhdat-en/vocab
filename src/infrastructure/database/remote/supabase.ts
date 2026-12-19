import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { APP_CONFIG } from '@/app/app-config';

let clientInstance: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (!APP_CONFIG.supabaseUrl || !APP_CONFIG.supabasePublishableKey) {
    return null;
  }
  if (!clientInstance) {
    clientInstance = createClient(APP_CONFIG.supabaseUrl, APP_CONFIG.supabasePublishableKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    });
  }
  return clientInstance;
}
