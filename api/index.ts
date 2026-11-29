import type { Request, Response } from 'express';
import app from '../server.ts';

export default function handler(req: Request, res: Response) {
  const rawUrl = req.url || '/';
  const qIndex = rawUrl.indexOf('?');
  if (qIndex !== -1) {
    const params = new URLSearchParams(rawUrl.slice(qIndex + 1));
    const rewrittenPath = params.get('__vercel_path');
    if (rewrittenPath) {
      params.delete('__vercel_path');
      const remainingQuery = params.toString();
      req.url = `${rewrittenPath.startsWith('/') ? rewrittenPath : `/${rewrittenPath}`}${
        remainingQuery ? `?${remainingQuery}` : ''
      }`;
    }
  }
  return app(req, res);
}
