#!/usr/bin/env node
/**
 * Daily Costco Scraper
 *
 * Reads zip codes from costcozipcodes.txt, searches each store for "juice",
 * and saves all results to a timestamped CSV in the results/ folder.
 *
 * Usage:
 *   node run-daily.js
 *   node run-daily.js --keyword "kirkland water"
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { runWorkflow } from './costco-server.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// --- Configuration ---
const DEFAULT_KEYWORD = 'juice';
const LIMIT_PER_STORE = 24;
const DELAY_BETWEEN_STORES_MS = 2000; // 2 seconds between stores to avoid rate limiting
const MAX_RETRIES = 2;

/**
 * Load and clean zip codes from the text file
 */
function loadZipCodes() {
  const filePath = path.join(__dirname, 'costcozipcodes.txt');
  const raw = fs.readFileSync(filePath, 'utf-8');
  const lines = raw.split('\n');

  const zipCodes = [];
  for (const line of lines) {
    const trimmed = line.trim();
    // Skip header, empty lines
    if (!trimmed || trimmed.toLowerCase() === 'zipcode') continue;

    // Handle entries like "98632 or 49331" -> take first one
    // Handle entries like "27704, 27705" -> take first one
    // Handle entries like "29414-5664" -> take first 5 digits
    // Handle entries like "00959-5208" -> take first 5 digits
    const parts = trimmed.split(/\s+or\s+|,\s*/);
    for (const part of parts) {
      const cleaned = part.trim().substring(0, 5);
      if (/^\d{5}$/.test(cleaned)) {
        zipCodes.push(cleaned);
      }
    }
  }

  // Remove duplicates
  return [...new Set(zipCodes)];
}

/**
 * Sleep for a given number of milliseconds
 */
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Escape a value for CSV (handle commas, quotes, newlines)
 */
function csvEscape(val) {
  if (val == null) return '';
  const str = String(val);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Main daily run
 */
async function main() {
  // Parse keyword from command line args
  let keyword = DEFAULT_KEYWORD;
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--keyword' && i + 1 < args.length) {
      keyword = args[i + 1];
      i++;
    }
  }

  console.log(`=== Costco Daily Scraper ===`);
  console.log(`Keyword: "${keyword}"`);
  console.log(`Started: ${new Date().toLocaleString()}`);
  console.log();

  // Load zip codes
  const zipCodes = loadZipCodes();
  console.log(`Loaded ${zipCodes.length} zip codes`);

  // Create results directory
  const resultsDir = path.join(__dirname, 'results');
  if (!fs.existsSync(resultsDir)) {
    fs.mkdirSync(resultsDir);
  }

  // Create output CSV with timestamp
  const dateStr = new Date().toISOString().split('T')[0]; // e.g. 2026-03-03
  const csvPath = path.join(resultsDir, `costco-${keyword.replace(/\s+/g, '_')}-${dateStr}.csv`);

  // Write CSV header
  const header = [
    'date', 'zipCode', 'warehouseId', 'warehouseName',
    'warehouseCity', 'warehouseState', 'itemName', 'price',
    'availability', 'deliveryOptions', 'partNumber'
  ].join(',');
  fs.writeFileSync(csvPath, header + '\n');

  // Track progress
  let successCount = 0;
  let errorCount = 0;
  const errors = [];
  const startTime = Date.now();

  // Process each zip code
  for (let i = 0; i < zipCodes.length; i++) {
    const zip = zipCodes[i];
    const progress = `[${i + 1}/${zipCodes.length}]`;

    let attempt = 0;
    let success = false;

    while (attempt <= MAX_RETRIES && !success) {
      try {
        if (attempt > 0) {
          console.log(`  Retry ${attempt} for ${zip}...`);
          await sleep(3000); // Extra wait before retry
        }

        const result = await runWorkflow({
          keyword,
          zipCode: zip,
          limit: LIMIT_PER_STORE
        });

        const wh = result.warehouse;
        const items = result.items || [];

        // Write each item as a row in the CSV
        for (const item of items) {
          const row = [
            dateStr,
            zip,
            wh.id,
            csvEscape(wh.name),
            csvEscape(wh.city),
            wh.state,
            csvEscape(item.name),
            item.price,
            csvEscape(Array.isArray(item.availability) ? item.availability.join('; ') : item.availability),
            csvEscape(Array.isArray(item.deliveryOptions) ? item.deliveryOptions.join('; ') : item.deliveryOptions),
            item.partNumber
          ].join(',');
          fs.appendFileSync(csvPath, row + '\n');
        }

        console.log(`${progress} ${zip} -> ${wh.name} (${wh.city}, ${wh.state}) - ${items.length} items`);
        successCount++;
        success = true;

      } catch (err) {
        attempt++;
        if (attempt > MAX_RETRIES) {
          console.error(`${progress} ${zip} -> FAILED: ${err.message}`);
          errorCount++;
          errors.push({ zip, error: err.message });
        }
      }
    }

    // Wait between stores to be polite to the API
    if (i < zipCodes.length - 1) {
      await sleep(DELAY_BETWEEN_STORES_MS);
    }
  }

  // Summary
  const elapsed = ((Date.now() - startTime) / 1000 / 60).toFixed(1);
  console.log();
  console.log(`=== Done ===`);
  console.log(`Completed: ${new Date().toLocaleString()}`);
  console.log(`Duration: ${elapsed} minutes`);
  console.log(`Success: ${successCount}/${zipCodes.length} stores`);
  console.log(`Errors: ${errorCount}`);
  console.log(`Results saved to: ${csvPath}`);

  // Save error log if there were failures
  if (errors.length > 0) {
    const errorLogPath = path.join(resultsDir, `errors-${dateStr}.json`);
    fs.writeFileSync(errorLogPath, JSON.stringify(errors, null, 2));
    console.log(`Error details saved to: ${errorLogPath}`);
  }
}

main().catch(err => {
  console.error(`Fatal error: ${err.message}`);
  process.exit(1);
});
