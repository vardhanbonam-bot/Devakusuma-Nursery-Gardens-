import sharp from 'sharp';
import fs from 'fs';
import path from 'path';

async function generate() {
  const svgPath = path.resolve('public/icon.svg');
  if (!fs.existsSync(svgPath)) {
    console.error('public/icon.svg not found!');
    process.exit(1);
  }

  console.log('Generating PNG icons from SVG...');

  // Create 192x192 PNG
  await sharp(svgPath)
    .resize(192, 192)
    .png()
    .toFile('public/icon-192.png');
  console.log('Generated public/icon-192.png');

  // Create 512x512 PNG
  await sharp(svgPath)
    .resize(512, 512)
    .png()
    .toFile('public/icon-512.png');
  console.log('Generated public/icon-512.png');

  // Create 180x180 PNG for Apple devices
  await sharp(svgPath)
    .resize(180, 180)
    .png()
    .toFile('public/apple-touch-icon.png');
  console.log('Generated public/apple-touch-icon.png');

  // Create 32x32 standard Favicon PNG as additional fallback
  await sharp(svgPath)
    .resize(32, 32)
    .png()
    .toFile('public/favicon.png');
  console.log('Generated public/favicon.png');

  console.log('All launcher icons generated successfully!');
}

generate().catch(err => {
  console.error('Error generating icons:', err);
  process.exit(1);
});
