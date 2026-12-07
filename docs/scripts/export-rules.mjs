// Exports rule metadata from the built package (../dist) for the docs site,
// and writes sitemap.xml + robots.txt. Run `pnpm build` at the repo root first.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const docsRoot = resolve(here, '..');
const { rules } = await import(resolve(docsRoot, '../dist/index.js'));

const SITE_URL = (process.env.NUXT_PUBLIC_SITE_URL || 'https://cnkbekir.github.io/nuxt-ui-scan').replace(/\/$/, '');

export const slugFor = (id) => id.toLowerCase().replace(/_/g, '-');

const data = rules.map((r) => ({
  id: r.id,
  slug: slugFor(r.id),
  name: r.name,
  category: r.category,
  kind: r.kind,
  weight: r.weight,
  framework: r.framework ?? 'all',
  description: r.description,
}));

mkdirSync(resolve(docsRoot, 'app/data'), { recursive: true });
writeFileSync(resolve(docsRoot, 'app/data/rules.json'), JSON.stringify(data, null, 2) + '\n');

const today = new Date().toISOString().slice(0, 10);
const paths = ['/', '/rules', ...data.map((r) => `/rules/${r.slug}`)];
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${paths.map((p) => `  <url><loc>${SITE_URL}${p === '/' ? '/' : p}</loc><lastmod>${today}</lastmod></url>`).join('\n')}
</urlset>
`;

mkdirSync(resolve(docsRoot, 'public'), { recursive: true });
writeFileSync(resolve(docsRoot, 'public/sitemap.xml'), sitemap);
writeFileSync(resolve(docsRoot, 'public/robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`);

console.log(`Exported ${data.length} rules, sitemap with ${paths.length} URLs.`);
