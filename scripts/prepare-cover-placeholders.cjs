'use strict';

const { readdir, readFile, writeFile } = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('@playwright/test');
const { Client } = require('pg');

const staticTypes = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
};

async function* images(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) yield* images(file);
    if (entry.isFile() && !file.endsWith('.blur.jpg')) {
      const type = staticTypes[path.extname(file).toLowerCase()];
      if (type) yield { file, type };
    }
  }
}

async function updateStatic(directory, convert) {
  let count = 0;
  for await (const { file, type } of images(directory)) {
    const dataUrl = await convert(await readFile(file), type);
    if (!dataUrl) throw new Error('Não foi possível decodificar ' + file);
    await writeFile(file + '.blur.jpg', Buffer.from(dataUrl.split(',')[1], 'base64'));
    count += 1;
  }
  return count;
}

async function updateDatabase(connectionString, convert) {
  const db = new Client({ connectionString });
  await db.connect();
  let count = 0;
  let cursor = '';
  try {
    for (;;) {
      const { rows } = await db.query(
        'SELECT "eventId", "mimeType", "data" FROM "EventCover" WHERE "placeholder" IS NULL AND "eventId" > $1 ORDER BY "eventId" LIMIT 10',
        [cursor],
      );
      if (!rows.length) return count;
      for (const row of rows) {
        cursor = row.eventId;
        const placeholder = await convert(row.data, row.mimeType);
        if (!placeholder) { console.warn('Capa sem miniatura, ID ' + row.eventId); continue; }
        // An upload that replaces the cover while it is being processed wins.
        const result = await db.query(
          'UPDATE "EventCover" SET "placeholder" = $1 WHERE "eventId" = $2 AND "placeholder" IS NULL AND "data" = $3',
          [placeholder, row.eventId, row.data],
        );
        count += result.rowCount;
      }
    }
  } finally {
    await db.end();
  }
}

async function main() {
  const [mode, directory] = process.argv.slice(2);
  if (mode !== '--static' && mode !== '--database') {
    throw new Error('Use --static [pasta] ou --database.');
  }
  const connectionString = process.env.SIGE_COVER_BACKFILL_DATABASE_URL;
  if (mode === '--database' && !connectionString) {
    throw new Error('Configure SIGE_COVER_BACKFILL_DATABASE_URL para o banco de homologação.');
  }
  const modulePath = path.join(__dirname, '../web/shared/core/progressive-cover.mjs');
  const moduleUrl = 'data:text/javascript;base64,' + (await readFile(modulePath)).toString('base64');
  const browser = await chromium.launch({ executablePath: process.env.SIGE_CHROMIUM_EXECUTABLE });
  try {
    const page = await browser.newPage();
    const convert = (bytes, type) => page.evaluate(async ({ encoded, type, moduleUrl }) => {
      const { placeholderForFile } = await import(moduleUrl);
      const buffer = Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
      return placeholderForFile(new File([buffer], 'cover', { type }));
    }, { encoded: bytes.toString('base64'), type, moduleUrl });
    const defaultDirectory = path.join(__dirname, '../assets/event-covers');
    const count = mode === '--static'
      ? await updateStatic(directory || defaultDirectory, convert)
      : await updateDatabase(connectionString, convert);
    console.log('Miniaturas geradas: ' + count);
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
