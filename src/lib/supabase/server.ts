import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

export async function createClient() {
  const cookieStore = await cookies();

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          } catch {
            // Appelé depuis un Server Component — ignoré (le middleware rafraîchit la session).
          }
        },
      },
    }
  );
}

/** Client Supabase si la personne connectée a l'accès complet, sinon null (routes /api). */
export async function createOwnerClient() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: role, error } = await supabase.rpc("my_role");
  // PGRST202 : migration_vendeurs.sql pas encore exécutée, tout compte est propriétaire.
  return role === "owner" || error?.code === "PGRST202" ? supabase : null;
}
