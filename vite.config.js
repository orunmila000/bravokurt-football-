import { defineConfig } from 'vite';

// /yt/<channelId> serves an official channel's public YouTube RSS feed from our own origin.
// On Render this is a rewrite rule on the static site (see README); locally Vite proxies it.
const yt = {
  '/yt': {
    target: 'https://www.youtube.com',
    changeOrigin: true,
    rewrite: path => {
      const id = (path.match(/^\/yt\/(UC[\w-]{20,24})(?:[/?#]|$)/) || [])[1];
      return id ? '/feeds/videos.xml?channel_id=' + id : '/feeds/videos.xml?channel_id=invalid';
    }
  }
};

const securityHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
  'Content-Security-Policy': "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; upgrade-insecure-requests; script-src 'self' 'unsafe-inline' 'unsafe-eval' https:; style-src 'self' 'unsafe-inline' https:; img-src 'self' data: blob: https:; font-src 'self' data: https:; connect-src 'self' https: ws: wss:; frame-src https:; media-src 'self' https: blob:; worker-src 'self'; manifest-src 'self'; child-src https:"
};

export default defineConfig({
  server: { proxy: yt, headers: securityHeaders },
  preview: { proxy: yt, headers: securityHeaders }
});
