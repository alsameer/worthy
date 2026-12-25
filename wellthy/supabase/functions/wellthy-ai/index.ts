// Wellthy AI: reads reports and writes plain explanations. All rules are in core.js.
// Secrets: WELLTHY_ANTHROPIC_API_KEY (a key from an organisation with the no-retention agreement).
// Optional: WELLTHY_AI_MODEL, WELLTHY_ORIGINS (comma separated). SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY come from Supabase.
// The default model is claude-opus-5-5 because newer Opus models keep requests for 30 days unless Anthropic agrees otherwise.
import Anthropic from 'npm:@anthropic-ai/sdk';
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { handle } from './core.js';

const env = (k: string) => Deno.env.get(k) || '';
const sb = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false }, db: { schema: 'wellthy' } });
const key = env('WELLTHY_ANTHROPIC_API_KEY'), ai = key ? new Anthropic({ apiKey: key, timeout: 120_000, maxRetries: 1 }) : null;

Deno.serve((req) => handle(req, {
  ready: !!ai, model: env('WELLTHY_AI_MODEL') || 'claude-opus-5-5', origins: (env('WELLTHY_ORIGINS') || 'https://wellthy.worthy.co.in').split(','),
  userId: async (token: string) => (await sb.auth.getUser(token)).data.user?.id,
  rpc: async (fn: string, args: Record<string, unknown>) => { const { data, error } = await sb.rpc(fn, args); if (error) throw error; return data; },
  // deno-lint-ignore no-explicit-any
  ask: (r: any) => ai!.messages.create(r),
}));
