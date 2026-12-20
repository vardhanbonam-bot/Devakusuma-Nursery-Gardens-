import sharp from 'sharp';
import fs from 'fs';
import path from 'path';

const OBSIDIAN_BG = { r: 12, g: 18, b: 14, alpha: 1 };

async function makeMaskableIcon(svgPath, outFile, canvasSize, logoRatio) {
  const innerSize = Math.round(canvasSize * logoRatio);
  const logoBuffer = await sharp(svgPath)
    .resize(innerSize, innerSize)
    .png()
    .toBuffer();

  await sharp({
    create: {
      width: canvasSize,
      height: canvasSize,
      channels: 4,
      background: OBSIDIAN_BG,
    },
  })
    .composite([{ input: logoBuffer, gravity: 'centre' }])
    .png()
    .toFile(outFile);
}

async function generate() {
  const svgPath = path.resolve('public/icon.svg');
  if (!fs.existsSync(svgPath)) {
    console.error('public/icon.svg not found!');
    process.exit(1);
  }

  console.log('Generating unified PNG icons from public/icon.svg...');

  // Standard transparent circular icons for browser & PWA "any" usage
  await sharp(svgPath).resize(192, 192).png().toFile('public/icon-192.png');
  console.log('Generated public/icon-192.png');

  await sharp(svgPath).resize(512, 512).png().toFile('public/icon-512.png');
  console.log('Generated public/icon-512.png');

  // Full-bleed obsidian maskable icons (badge inside Android safe zone)
  await makeMaskableIcon(svgPath, 'public/icon-maskable-192.png', 192, 0.8);
  console.log('Generated public/icon-maskable-192.png');

  await makeMaskableIcon(svgPath, 'public/icon-maskable-512.png', 512, 0.8);
  console.log('Generated public/icon-maskable-512.png');

  // Apple touch icon (opaque obsidian canvas so iOS never adds white/artifact corners)
  await makeMaskableIcon(svgPath, 'public/apple-touch-icon.png', 180, 0.86);
  console.log('Generated public/apple-touch-icon.png');

  // Crisp 32x32 Favicon PNG
  await sharp(svgPath).resize(32, 32).png().toFile('public/favicon.png');
  console.log('Generated public/favicon.png');

  console.log('All unified launcher icons generated successfully!');
}

generate().catch((err) => {
  console.error('Error generating icons:', err);
  process.exit(1);
});
