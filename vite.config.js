import { defineConfig } from 'vite';

// /yt/<channelId> serves an official channel's public YouTube RSS feed from our own origin.
// On Render this is a rewrite rule on the static site (see README); locally Vite proxies it.
const yt = {
  '/yt': {
    target: 'https://www.youtube.com',
    changeOrigin: true,
    rewrite: path => path.replace(/^\/yt\/([\w-]+).*$/, '/feeds/videos.xml?channel_id=$1')
  }
};

export default defineConfig({
  server: { proxy: yt },
  preview: { proxy: yt }
});
