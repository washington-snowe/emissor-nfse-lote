import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseConfig } from "@/lib/config";
import { isSessionCookie, sessionCookieOptions, sessionCookiePolicyMarker } from "@/lib/supabase/session-cookies";

export async function proxy(request: NextRequest) {
  const config = getSupabaseConfig(process.env);
  let response = NextResponse.next({ request });
  if (!config || ["/entrar", "/criar-conta", "/verificar-acesso"].includes(request.nextUrl.pathname)) {
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }
  let sessionWritten = false;
  const supabase = createServerClient(config.url, config.key, {
    cookieOptions: sessionCookieOptions,
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(values) {
        sessionWritten ||= values.some(({ name }) => isSessionCookie(name, config.url));
        values.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        values.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
      },
    },
  });
  try {
    // Refresh expiring tokens here. Protected routes verify identity with getUser before reading data.
    const { data: { session } } = await supabase.auth.getSession();
    const path=request.nextUrl.pathname;
    const accountRoute=path==="/painel/conta/assinatura"||path.startsWith("/painel/conta/assinatura/")||path==="/painel/conta/perfil"||path==="/painel/conta/login";
    const historicalRoute=path==="/painel/notas"||path.startsWith("/painel/notas/documentos/")||path.startsWith("/painel/notas/lotes/");
    if(session&&request.method==="GET"&&path.startsWith("/painel")&&!accountRoute&&!historicalRoute){
      let entitled=false;
      try{const access=await supabase.rpc("rex_issuance_access");entitled=!access.error&&access.data?.allowed===true;}catch{/* A failed access check never grants use. */}
      if(!entitled){
        const destination=request.nextUrl.clone();destination.pathname="/painel/conta/assinatura";destination.search="?acesso=plano";
        const paywall=NextResponse.redirect(destination);
        for(const cookie of response.cookies.getAll())paywall.cookies.set(cookie);
        paywall.headers.set("Cache-Control","private, no-store");return paywall;
      }
    }
    if (session && !request.cookies.has(sessionCookiePolicyMarker)) {
      // Reapply secure cookie attributes without using the cookie as authorization.
      const maxAge = 400 * 24 * 60 * 60;
      if (!sessionWritten) {
        for (const { name, value } of request.cookies.getAll()) {
          if (isSessionCookie(name, config.url)) {
            response.cookies.set(name, value, { ...sessionCookieOptions, maxAge });
          }
        }
      }
      response.cookies.set(sessionCookiePolicyMarker, "1", { ...sessionCookieOptions, maxAge });
    }
  } catch {
    // Protected pages revalidate the user and fail closed if Auth is unavailable.
  }
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  matcher: ["/painel/:path*", "/prototipo", "/entrar", "/criar-conta", "/verificar-acesso"],
};
