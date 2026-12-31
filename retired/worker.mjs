const headers = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow',
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'none'; form-action 'none'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
};

export function retiredSite(assets) {
  return {
    fetch(request) {
      const { pathname } = new URL(request.url);
      if (pathname.startsWith('/api/')) {
        return Response.json({ error: 'Between Turns has moved. Start a new room at betweenturns.vercel.app.' },
          { status: 410, headers });
      }
      if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405, headers });
      const page = ['/', '/decks', '/decks/', '/room.html'].includes(pathname) || /^\/room(?:\/.*)?$/.test(pathname);
      const asset = assets.get(page ? '/index.html' : pathname);
      if (!asset) return new Response(null, { status: 404, headers });
      return new Response(request.method === 'HEAD' ? null : asset.body, {
        headers: { ...headers, 'Content-Type': asset.type },
      });
    },
  };
}
