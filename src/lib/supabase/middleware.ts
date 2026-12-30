import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  // Si Supabase n'est pas encore configuré, ne pas bloquer.
  if (!url || !key) return response;

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options)
        );
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const path = request.nextUrl.pathname;
  const isAuthRoute = path.startsWith("/login");

  if (!user && !isAuthRoute) {
    const redirect = request.nextUrl.clone();
    redirect.pathname = "/login";
    return NextResponse.redirect(redirect);
  }
  if (user && isAuthRoute) {
    const redirect = request.nextUrl.clone();
    redirect.pathname = "/";
    return NextResponse.redirect(redirect);
  }

  // Chaque compte dans son espace. Ceci n'est qu'un aiguillage : les accès sont
  // bloqués dans la base (supabase/migration_vendeurs.sql) et dans les routes /api.
  if (user && !path.startsWith("/api")) {
    const { data: role } = await supabase.rpc("my_role");
    // Rôle inconnu (réseau, migration pas encore exécutée) : on laisse passer.
    if (role && (role !== "owner") !== (path === "/vendeur")) {
      const redirect = request.nextUrl.clone();
      redirect.pathname = role === "owner" ? "/" : "/vendeur";
      const res = NextResponse.redirect(redirect);
      response.cookies.getAll().forEach((c) => res.cookies.set(c)); // session peut-être renouvelée à l'instant
      return res;
    }
  }

  return response;
}
