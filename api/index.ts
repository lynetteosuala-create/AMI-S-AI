import type { Request, Response } from 'express';
import app from '../server.ts';

export default function handler(req: Request, res: Response) {
  try {
    const rawUrl = req.url || '/';
    const qIndex = rawUrl.indexOf('?');
    if (qIndex !== -1) {
      const params = new URLSearchParams(rawUrl.slice(qIndex + 1));
      const rewrittenPath = params.get('__vercel_path');
      if (rewrittenPath && !rewrittenPath.startsWith('/api/index')) {
        params.delete('__vercel_path');
        const remainingQuery = params.toString();
        const normalizedPath = rewrittenPath.startsWith('/') ? rewrittenPath : `/${rewrittenPath}`;
        req.url = `${normalizedPath}${remainingQuery ? `?${remainingQuery}` : ''}`;
      }
    }
    return app(req, res);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Backend serverless handler error.';
    if (!res.headersSent) {
      res.status(500).setHeader('Content-Type', 'application/json; charset=utf-8');
      res.json({ error: message });
    }
    return;
  }
}
