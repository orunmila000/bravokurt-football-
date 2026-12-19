import sharp from 'sharp';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = process.cwd();
const publicDir = resolve(root, 'public');
await mkdir(publicDir, { recursive: true });

const outputs = [
  {
    input: resolve(publicDir, 'social-preview.svg'),
    output: resolve(publicDir, 'social-preview.png'),
    width: 1200,
    height: 630,
    label: 'Open Graph share preview'
  },
  {
    input: resolve(publicDir, 'icon.svg'),
    output: resolve(publicDir, 'icon-192.png'),
    width: 192,
    height: 192,
    label: 'PWA 192px app icon'
  },
  {
    input: resolve(publicDir, 'icon.svg'),
    output: resolve(publicDir, 'icon-512.png'),
    width: 512,
    height: 512,
    label: 'PWA 512px app icon'
  },
  {
    input: resolve(publicDir, 'icon.svg'),
    output: resolve(publicDir, 'apple-touch-icon.png'),
    width: 180,
    height: 180,
    label: 'Apple touch icon'
  }
];

for (const asset of outputs) {
  await sharp(asset.input, { density: 192 })
    .resize(asset.width, asset.height, { fit: 'contain', background: '#0b0f14' })
    .png({ compressionLevel: 9 })
    .toFile(asset.output);
  const metadata = await sharp(asset.output).metadata();
  if (metadata.width !== asset.width || metadata.height !== asset.height || metadata.format !== 'png') {
    throw new Error(`Invalid generated asset: ${asset.label}`);
  }
  process.stdout.write(`Generated ${asset.label}: ${metadata.width}x${metadata.height} PNG\n`);
}

const maskableInner = 410;
const maskablePad = Math.round((512 - maskableInner) / 2);
const maskableIcon = await sharp(resolve(publicDir, 'icon.svg'), { density: 192 })
  .resize(maskableInner, maskableInner, { fit: 'contain', background: '#0b0f14' })
  .png()
  .toBuffer();
await sharp({
  create: { width: 512, height: 512, channels: 4, background: '#0b0f14' }
})
  .composite([{ input: maskableIcon, left: maskablePad, top: maskablePad }])
  .png({ compressionLevel: 9 })
  .toFile(resolve(publicDir, 'icon-512-maskable.png'));
const maskableMeta = await sharp(resolve(publicDir, 'icon-512-maskable.png')).metadata();
if (maskableMeta.width !== 512 || maskableMeta.height !== 512 || maskableMeta.format !== 'png') {
  throw new Error('Invalid generated asset: PWA 512px maskable icon');
}
process.stdout.write(`Generated PWA 512px maskable icon: ${maskableMeta.width}x${maskableMeta.height} PNG\n`);
