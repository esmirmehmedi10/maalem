// Worker entry point: the API lives in functions/api/[[path]].js, everything else is a static file from ./public.
import { onRequest } from '../functions/api/[[path]].js';
import { seoResponse } from '../functions/_lib/seo.js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      const path = url.pathname.slice(5).split('/').filter(Boolean);
      return onRequest({ request, env, params: { path } });
    }
    // Maalem, trade and city pages, sitemap.xml and robots.txt; everything else is a static file.
    const seo = await seoResponse(request, env);
    if (seo) return seo;
    return env.ASSETS.fetch(request);
  },
};
