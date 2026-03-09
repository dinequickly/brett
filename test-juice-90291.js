import { runWorkflow } from './costco-server.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function main() {
  const inputs = {
    keyword: "juice",
    zipCode: "90291",
    limit: 300
  };

  console.log(`Searching for "${inputs.keyword}" at zip code "${inputs.zipCode}" (Dual-Strategy enabled)...`);
  try {
    const result = await runWorkflow(inputs);
    
    const fileName = `results/test-juice-90291-dual.json`;
    fs.writeFileSync(path.join(__dirname, fileName), JSON.stringify(result, null, 2));
    
    console.log(`Success! Found ${result.items.length} total unique items.`);
    
    // Check for some expected items from your list
    const names = result.items.map(i => i.name.toLowerCase());
    const checks = [
      "pressed juicery",
      "pulp & press",
      "pulp and press",
      "suja",
      "martinell",
      "kirkland signature",
      "ocean spray",
      "pomegranate"
    ];

    console.log("\nMatches for requested brands/keywords:");
    checks.forEach(brand => {
      const count = names.filter(n => n.includes(brand)).length;
      console.log(`- ${brand}: ${count} items`);
    });

  } catch (err) {
    console.error(`FAILED: ${err.message}`);
    process.exit(1);
  }
}

main();
