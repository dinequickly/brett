#!/usr/bin/env node
/**
 * Standalone Costco Item Availability API Server
 *
 * Usage:
 *   node costco-server.js [--port 3847]
 */

import express from 'express';
import axios from 'axios';
import net from 'net';
import { HttpsProxyAgent } from 'https-proxy-agent';
import * as dotenv from 'dotenv';

// Load environment variables (PROXY_PASSWORD)
dotenv.config();

const defaultInputs = {
  keyword: "juice",
  zipCode: "90210",
  limit: 24
};

/**
 * Run the Costco item availability workflow
 */
async function runWorkflow(inputs) {
  const outputs = {};
  const { keyword, zipCode, limit } = inputs;

  // --- PROXY CONFIGURATION ---
  const useProxy = process.env.USE_PROXY === 'true';
  let httpsAgent = null;

  if (useProxy) {
    if (!process.env.PROXY_PASSWORD) {
      console.warn("WARNING: USE_PROXY is true but PROXY_PASSWORD is missing. Falling back to direct connection.");
    } else {
      const sessionId = Math.random().toString(36).substring(2, 12);
      const proxyHost = 'brd.superproxy.io';
      const proxyPort = 33335;
      const proxyUser = `brd-customer-hl_3b287351-zone-residential_proxy1-session-${sessionId}`;
      const proxyPass = process.env.PROXY_PASSWORD;
      const proxyUrl = `http://${proxyUser}:${proxyPass}@${proxyHost}:${proxyPort}`;

      httpsAgent = new HttpsProxyAgent(proxyUrl, {
        rejectUnauthorized: false
      });
      console.log(`Using Bright Data Proxy (Session: ${sessionId})`);
    }
  } else {
    console.log("Using direct connection (No Proxy)");
  }

  const client = axios.create({
    timeout: 60000,
    httpsAgent: httpsAgent || undefined,
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36',
      'Accept': 'application/json, text/plain, */*',
      'Accept-Language': 'en-US,en;q=0.9'
    }
  });
  // ---------------------------

  // Step 1: Resolve warehouse
  outputs.warehouse = await (async () => {
    const geoUrl = "https://geocodeservice.costco.com/Locations";
    const geoResp = await client.get(geoUrl, {
      params: { q: inputs.zipCode },
      headers: { 'Referer': 'https://www.costco.com/' }
    });
    if (!geoResp.data || geoResp.data.length === 0) throw new Error("Zip code not found");
    const { latitude, longitude } = geoResp.data[0];

    const whUrl = "https://ecom-api.costco.com/core/warehouse-locator/v1/warehouses.json";
    const whResp = await client.get(whUrl, {
      params: {
        latitude,
        longitude,
        limit: 1,
        openingDate: new Date().toISOString().split('T')[0]
      },
      headers: {
        'Referer': 'https://www.costco.com/',
        'client-identifier': '7c71124c-7bf1-44db-bc9d-498584cd66e5'
      }
    });
    if (!whResp.data.warehouses || whResp.data.warehouses.length === 0) throw new Error("No warehouses found");
    const w = whResp.data.warehouses[0];
    return {
      id: w.warehouseId,
      name: w.name[0].value,
      city: w.address.city,
      state: w.address.territory
    };
  })();

  // Step 2: Search items
  // We perform TWO searches to ensure we get both warehouse-specific items and broad catalog items (like Pressed Juicery)
  outputs.items = await (async () => {
    const searchUrl = "https://search.costco.com/api/apps/www_costco_com/query/www_costco_com_search";
    const allItemsMap = new Map(); // Use a Map to deduplicate by partNumber

    // Search Strategy 1: Warehouse-specific (with whloc/loc)
    // Search Strategy 2: Broad Catalog (no whloc/loc, no filter)
    const strategies = [
      { name: "Warehouse", params: { whloc: `${outputs.warehouse.id}-wh`, loc: `${outputs.warehouse.id}-wh` } },
      { name: "Broad", params: {} }
    ];

    for (const strategy of strategies) {
      let start = 0;
      const rowsPerPage = 50; // Increased for better coverage
      let strategyFound = 0;
      console.log(`[Search] Starting ${strategy.name} strategy...`);

      do {
        const params = {
          expoption: 'lucidworks',
          q: inputs.keyword,
          locale: 'en-US',
          start: start,
          rows: rowsPerPage,
          ...strategy.params
        };

        const response = await client.get(searchUrl, {
          params,
          headers: {
            'Referer': 'https://www.costco.com/',
            'x-api-key': '273db6be-f015-4de7-b0d6-dd4746ccd5c3'
          }
        });

        const data = response.data.response;
        const pageItems = data.docs.map(d => ({
          name: d.item_product_name,
          price: d.item_location_pricing_salePrice,
          availability: d.item_location_availability,
          deliveryOptions: d.item_program_eligibility,
          partNumber: d.item_partnumber
        }));

        pageItems.forEach(item => {
          // Fix: Ensure we don't collapse all items with 'undefined' partNumber into one.
          // We use partNumber if available, otherwise name.
          const uniqueId = (item.partNumber && item.partNumber !== "undefined") ? item.partNumber : item.name;
          if (!allItemsMap.has(uniqueId)) {
            allItemsMap.set(uniqueId, item);
            strategyFound++;
          }
        });

        console.log(`[Search] ${strategy.name}: Found ${pageItems.length} items on this page (Total unique so far: ${allItemsMap.size})`);
        
        start += pageItems.length;

        if (inputs.limit && allItemsMap.size >= inputs.limit) {
          break;
        }

        if (pageItems.length === 0 || start >= data.numFound) {
          break;
        }

        await new Promise(r => setTimeout(r, 200));
      } while (start < 500); // Sanity cap for broad searches

      if (inputs.limit && allItemsMap.size >= inputs.limit) {
        break;
      }
    }

    const finalItems = Array.from(allItemsMap.values());
    return inputs.limit ? finalItems.slice(0, inputs.limit) : finalItems;
  })();

  return outputs;
}

/**
 * Find an available port, starting from the requested port
 */
function findAvailablePort(startPort) {
  return new Promise((resolve, reject) => {
    const checkPort = (port) => {
      if (port > startPort + 100) {
        reject(new Error(`Could not find available port after trying 100 ports`));
        return;
      }

      const server = net.createServer();
      server.listen(port, () => {
        server.once('close', () => resolve(port));
        server.close();
      });

      server.on('error', (err) => {
        if (err.code === 'EADDRINUSE') {
          checkPort(port + 1);
        } else {
          reject(err);
        }
      });
    };

    checkPort(startPort);
  });
}

/**
 * Parse command line arguments
 */
function parseArgs() {
  const args = process.argv.slice(2);
  const flags = {};

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--port' && i + 1 < args.length) {
      flags.port = parseInt(args[i + 1], 10);
      i++;
    } else if (args[i] === '--help' || args[i] === '-h') {
      flags.help = true;
    }
  }

  return flags;
}

// Export runWorkflow so the daily runner script can use it
export { runWorkflow };

/**
 * Main server setup
 */
async function main() {
  const flags = parseArgs();

  if (flags.help) {
    console.log(`
Costco Item Availability API Server

Usage:
  node costco-server.js [--port 3847]

Options:
  --port <number>  Port to listen on (default: 3847)
  --help, -h       Show this help message
`);
    process.exit(0);
  }

  const requestedPort = flags.port || 3847;

  let actualPort = requestedPort;
  try {
    actualPort = await findAvailablePort(requestedPort);
  } catch (err) {
    console.error(`Failed to find available port: ${err.message}`);
    process.exit(1);
  }

  const app = express();
  app.use(express.json());

  app.get('/api/costco', async (req, res) => {
    const startTime = Date.now();
    try {
      const inputs = {
        keyword: req.query.keyword || defaultInputs.keyword,
        zipCode: req.query.zipCode || defaultInputs.zipCode,
        limit: req.query.limit ? parseInt(req.query.limit, 10) : 500
      };

      const outputs = await runWorkflow(inputs);
      res.json({
        success: true,
        duration: `${((Date.now() - startTime) / 1000).toFixed(2)}s`,
        outputs
      });
    } catch (err) {
      res.status(500).json({
        success: false,
        error: err.message,
        duration: `${((Date.now() - startTime) / 1000).toFixed(2)}s`
      });
    }
  });

  app.post('/api/costco', async (req, res) => {
    const startTime = Date.now();
    try {
      const inputs = {
        keyword: req.body.keyword || defaultInputs.keyword,
        zipCode: req.body.zipCode || defaultInputs.zipCode,
        limit: req.body.limit || 500
      };

      const outputs = await runWorkflow(inputs);
      res.json({
        success: true,
        duration: `${((Date.now() - startTime) / 1000).toFixed(2)}s`,
        outputs
      });
    } catch (err) {
      res.status(500).json({
        success: false,
        error: err.message,
        duration: `${((Date.now() - startTime) / 1000).toFixed(2)}s`
      });
    }
  });

  app.get('/health', (req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  const server = app.listen(actualPort, () => {
    console.log(`Costco API Server Running on port ${actualPort}`);
    console.log(`Example: http://localhost:${actualPort}/api/costco?keyword=juice&zipCode=90210`);
  });

  process.on('SIGINT', () => server.close(() => process.exit(0)));
  process.on('SIGTERM', () => server.close(() => process.exit(0)));
}

// Only start the Express server when this file is run directly (not imported)
const isMainModule = process.argv[1] && (
  process.argv[1].endsWith('costco-server.js') ||
  process.argv[1].endsWith('costco-server')
);

if (isMainModule) {
  main().catch((err) => {
    console.error(`Failed to start server: ${err.message}`);
    process.exit(1);
  });
}
