import axios from 'axios';

async function debug() {
  const client = axios.create({
    timeout: 30000,
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36',
      'Accept': 'application/json, text/plain, */*',
      'Referer': 'https://www.costco.com/',
      'x-api-key': '273db6be-f015-4de7-b0d6-dd4746ccd5c3'
    }
  });

  const searchUrl = "https://search.costco.com/api/apps/www_costco_com/query/www_costco_com_search";
  const params = {
    expoption: 'lucidworks',
    q: 'juice',
    locale: 'en-US',
    start: 0,
    rows: 50,
    whloc: '479-wh',
    loc: '479-wh'
  };

  try {
    const resp = await client.get(searchUrl, { params });
    console.log("Status:", resp.status);
    console.log("Total found (numFound):", resp.data.response.numFound);
    console.log("Items returned (docs.length):", resp.data.response.docs.length);
    
    resp.data.response.docs.slice(0, 10).forEach((d, i) => {
      console.log(`${i+1}. ${d.item_product_name} | Part: ${d.item_partnumber} | Eligibility: ${d.item_program_eligibility}`);
    });

  } catch (err) {
    console.error("Error:", err.message);
  }
}

debug();
