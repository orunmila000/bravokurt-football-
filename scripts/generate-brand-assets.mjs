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
    .resize(asset.width, asset.height, { fit: 'contain', background: '#07111f' })
    .png({ compressionLevel: 9 })
    .toFile(asset.output);
  const metadata = await sharp(asset.output).metadata();
  if (metadata.width !== asset.width || metadata.height !== asset.height || metadata.format !== 'png') {
    throw new Error(`Invalid generated asset: ${asset.label}`);
  }
  process.stdout.write(`Generated ${asset.label}: ${metadata.width}x${metadata.height} PNG\n`);
}
