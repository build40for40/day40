import { adminRoutes } from './admin';
import type { Env } from './env';
import { json, Oops } from './http';
import { playRoutes } from './play';

const BASE = '/day40/api';

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    try {
      if (!pathname.startsWith(`${BASE}/`)) throw new Oops(404, 'Not found.');
      const path = pathname.slice(BASE.length).replace(/\/$/, '');
      if (path.startsWith('/admin/')) return await adminRoutes(request, env, path);
      const response = await playRoutes(request, env, path);
      if (!response) throw new Oops(404, 'Not found.');
      return response;
    } catch (err) {
      if (err instanceof Oops) return json({ error: err.message }, err.status);
      console.error(err);
      return json({ error: 'Something went wrong. Try again in a minute.' }, 500);
    }
  },
} satisfies ExportedHandler<Env>;
