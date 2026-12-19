const base = process.env.PRODUCTION_URL || 'https://bravokurt-football-03ez.onrender.com';
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

for (let attempt = 1; attempt <= 30; attempt++) {
  try {
    const [page, manifest] = await Promise.all([
      fetch(base, { cache: 'no-store', signal: AbortSignal.timeout(10000) }),
      fetch(base + '/manifest.webmanifest', { cache: 'no-store', signal: AbortSignal.timeout(10000) })
    ]);
    if (!page.ok || !manifest.ok) throw new Error(`HTTP ${page.status}/${manifest.status}`);
    const html = await page.text();
    const data = await manifest.json();
    if (!html.includes('BravoScore') || !Array.isArray(data.icons) || !data.icons.some(icon => icon.src === '/icon-512.png' || icon.src === '/icon.svg')) {
      throw new Error('The new release is not visible on the production CDN yet');
    }
    const icon = await fetch(base + '/icon.svg', { cache: 'no-store', signal: AbortSignal.timeout(10000) });
    if (!icon.ok) throw new Error(`App icon returned HTTP ${icon.status}`);
    console.log(`Production release verified at ${base}`);
    process.exit(0);
  } catch (error) {
    console.log(`Waiting for Render release (${attempt}/30): ${error.message}`);
    await pause(5000);
  }
}
console.error('Render production release did not become available within 150 seconds');
process.exit(1);
