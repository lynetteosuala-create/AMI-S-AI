import * as cheerio from 'cheerio';
import dns from 'dns/promises';
import net from 'net';

export interface LinkPreviewResult {
  url: string;
  finalUrl: string;
  domain: string;
  title: string;
  description: string;
  image: string | null;
  favicon: string | null;
  siteName: string;
  type: string;
  platforms: {
    whatsapp: { title: string; subtitle: string; domain: string; image: string | null };
    telegram: { siteName: string; title: string; description: string; image: string | null };
    facebook: { domain: string; title: string; description: string; image: string | null };
  };
}

function isPrivateOrBlockedIp(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // loopback
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast/reserved
    return false;
  }
  if (version === 6) {
    const normalized = ip.toLowerCase();
    if (normalized === '::1' || normalized === '::') return true;
    if (normalized.startsWith('fe80:') || normalized.startsWith('fc') || normalized.startsWith('fd')) {
      return true;
    }
    if (normalized.startsWith('::ffff:')) {
      const mapped = normalized.slice(7);
      if (net.isIP(mapped) === 4) return isPrivateOrBlockedIp(mapped);
    }
    return false;
  }
  return true;
}

async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Please enter a valid website URL starting with https:// or http://');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are supported.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URLs containing embedded credentials are not permitted.');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new Error('Private or local network URLs cannot be previewed.');
  }

  if (net.isIP(hostname)) {
    if (isPrivateOrBlockedIp(hostname)) {
      throw new Error('Private or loopback IP addresses cannot be previewed.');
    }
    return parsed;
  }

  let records: Array<{ address: string }>;
  try {
    records = await dns.lookup(hostname, { all: true });
  } catch {
    throw new Error(`Could not resolve domain "${hostname}". Please check the URL.`);
  }

  if (!records || records.length === 0) {
    throw new Error(`No DNS records found for "${hostname}".`);
  }

  for (const rec of records) {
    if (isPrivateOrBlockedIp(rec.address)) {
      throw new Error('Destination resolves to a private network address and was blocked.');
    }
  }

  return parsed;
}

function resolveMaybeRelativeUrl(candidate: string | undefined, base: URL): string | null {
  if (!candidate) return null;
  const trimmed = candidate.trim();
  if (!trimmed) return null;
  try {
    const resolved = new URL(trimmed, base);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') {
      return null;
    }
    return resolved.toString();
  } catch {
    return null;
  }
}

export async function fetchLinkPreview(rawUrl: string): Promise<LinkPreviewResult> {
  let currentUrl = await assertSafePublicUrl(rawUrl);
  let response: globalThis.Response | null = null;

  for (let redirects = 0; redirects < 4; redirects++) {
    response = await fetch(currentUrl.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(6500),
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; AmisAIPreviewBot/1.0)',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) {
        throw new Error('Website returned an incomplete redirect.');
      }
      const nextRaw = new URL(location, currentUrl).toString();
      currentUrl = await assertSafePublicUrl(nextRaw);
      continue;
    }
    break;
  }

  if (!response) {
    throw new Error('Unable to connect to the requested website.');
  }

  if (!response.ok) {
    throw new Error(`Website responded with status ${response.status} (${response.statusText || 'Unavailable'}).`);
  }

  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('text/html') && !contentType.includes('application/xhtml+xml')) {
    const domain = currentUrl.hostname.replace(/^www\./, '');
    return {
      url: rawUrl,
      finalUrl: currentUrl.toString(),
      domain,
      title: currentUrl.pathname.split('/').filter(Boolean).pop() || domain,
      description: `Direct ${contentType.split(';')[0] || 'resource'} link at ${domain}`,
      image: null,
      favicon: `${currentUrl.origin}/favicon.ico`,
      siteName: domain,
      type: 'resource',
      platforms: {
        whatsapp: { title: domain, subtitle: currentUrl.toString(), domain, image: null },
        telegram: { siteName: domain, title: domain, description: currentUrl.toString(), image: null },
        facebook: { domain: domain.toUpperCase(), title: domain, description: currentUrl.toString(), image: null },
      },
    };
  }

  const reader = response.body?.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  const maxBytes = 1024 * 1024 * 1.5; // 1.5MB cap

  if (reader) {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        totalBytes += value.byteLength;
        chunks.push(value);
        if (totalBytes >= maxBytes) {
          await reader.cancel().catch(() => {});
          break;
        }
      }
    }
  }

  const html = Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
  const $ = cheerio.load(html);

  const pickMeta = (...selectors: string[]) => {
    for (const sel of selectors) {
      const val = $(sel).attr('content')?.trim();
      if (val) return val;
    }
    return '';
  };

  const domain = currentUrl.hostname.replace(/^www\./, '');
  const title =
    pickMeta('meta[property="og:title"]', 'meta[name="twitter:title"]') ||
    $('title').first().text().trim() ||
    domain;

  const description =
    pickMeta(
      'meta[property="og:description"]',
      'meta[name="twitter:description"]',
      'meta[name="description"]'
    ) || `Visit ${domain} to view this page.`;

  const rawImage = pickMeta(
    'meta[property="og:image:secure_url"]',
    'meta[property="og:image"]',
    'meta[name="twitter:image"]',
    'meta[name="twitter:image:src"]'
  );
  const image = resolveMaybeRelativeUrl(rawImage, currentUrl);

  const rawIcon =
    $('link[rel="icon"]').attr('href') ||
    $('link[rel="shortcut icon"]').attr('href') ||
    $('link[rel="apple-touch-icon"]').attr('href') ||
    '/favicon.ico';
  const favicon = resolveMaybeRelativeUrl(rawIcon, currentUrl);

  const siteName = pickMeta('meta[property="og:site_name"]') || domain;
  const ogType = pickMeta('meta[property="og:type"]') || 'website';

  return {
    url: rawUrl,
    finalUrl: currentUrl.toString(),
    domain,
    title: title.slice(0, 180),
    description: description.slice(0, 320),
    image,
    favicon,
    siteName: siteName.slice(0, 80),
    type: ogType,
    platforms: {
      whatsapp: {
        title: title.slice(0, 120),
        subtitle: description.slice(0, 140),
        domain,
        image,
      },
      telegram: {
        siteName: siteName.slice(0, 60),
        title: title.slice(0, 140),
        description: description.slice(0, 220),
        image,
      },
      facebook: {
        domain: domain.toUpperCase(),
        title: title.slice(0, 120),
        description: description.slice(0, 180),
        image,
      },
    },
  };
}
