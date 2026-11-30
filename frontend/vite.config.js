import { defineConfig } from 'vite';

// Content-Security-Policy: the browser refuses to run any script that isn't one of our own files,
// so even if an XSS bug slipped through, injected <script> tags and inline event handlers won't execute.
// In production the same policy is also sent as an HTTP header (see vercel.json), which is stronger.
export const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com", // inline style="" attributes are used for layout
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

const cspMeta = {
  name: 'netsim-csp',
  apply: 'build', // the dev server needs inline scripts/websockets for hot reload
  transformIndexHtml: (html) => html.replace('<head>', `<head>\n<meta http-equiv="Content-Security-Policy" content="${CSP}">`),
};

// The API is served from the same origin as the app (/api), so the session cookie is first-party and
// no CORS is needed. Locally Vite forwards /api to Spring Boot; in production a Vercel rewrite does.
const API_PROXY = { '/api': { target: process.env.NETSIM_API || 'http://localhost:8080', changeOrigin: false } };

export default defineConfig({
  base: './',
  plugins: [cspMeta],
  server: { proxy: API_PROXY },
  preview: { proxy: API_PROXY },
  build: {
    // INLINE_ASSETS=1 embeds the globe textures in the bundle (needed for the Claude artifact host,
    // which only allows data: images). Normal builds keep them as cacheable files.
    assetsInlineLimit: process.env.INLINE_ASSETS ? 4 * 1024 * 1024 : 4096,
    chunkSizeWarningLimit: 2500,
  },
});
