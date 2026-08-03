import fs from 'fs';
import path from 'path';
import sharp from 'sharp';

const directoryToScan = path.join(process.cwd(), 'public');

async function processDirectory(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);

    if (entry.isDirectory()) {
      await processDirectory(fullPath);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (['.jpg', '.jpeg', '.png'].includes(ext)) {
        const dirName = path.dirname(fullPath);
        const baseName = path.basename(entry.name, ext);
        const newPath = path.join(dirName, `${baseName}.webp`);

        console.log(`Converting ${fullPath} to ${newPath}...`);
        try {
          await sharp(fullPath)
            .webp()
            .toFile(newPath);
          fs.unlinkSync(fullPath);
        } catch (error) {
          console.error(`Error processing ${fullPath}:`, error);
        }
      }
    }
  }
}

processDirectory(directoryToScan).then(() => {
  console.log('Finished converting images.');
}).catch(console.error);
