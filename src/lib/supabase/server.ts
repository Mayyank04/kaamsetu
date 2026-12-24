import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { cookies } from "next/headers";
import { env } from "@/lib/env";
import { resilientSupabaseFetch } from "@/lib/supabase/resilient-fetch";

/**
 * Creates a server-side Supabase client for Server Components,
 * Server Actions, and Route Handlers.
 */
export async function createServerSupabaseClient() {
  let cookieStore: any;
  try {
    cookieStore = await cookies();
  } catch {
    // When called outside Next.js request scope (e.g. standalone test runners)
    return createServerClient(
      env.NEXT_PUBLIC_SUPABASE_URL || "https://placeholder-kaamsetu.supabase.co",
      env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "placeholder-anon-key",
      {
        global: { fetch: resilientSupabaseFetch },
        cookies: {
          getAll() {
            return [];
          },
          setAll() {},
        },
      }
    );
  }

  return createServerClient(
    env.NEXT_PUBLIC_SUPABASE_URL || "https://placeholder-kaamsetu.supabase.co",
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "placeholder-anon-key",
    {
      global: { fetch: resilientSupabaseFetch },
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
          try {
            cookiesToSet.forEach(({ name, value, options }) => {
              cookieStore.set(name, value, options);
            });
          } catch {
            // The `setAll` method was called from a Server Component.
            // This can be ignored if you have middleware refreshing user sessions.
          }
        },
      },
    }
  );
}
