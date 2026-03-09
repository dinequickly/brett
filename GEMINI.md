# CostcoScraper

A Node.js-based tool for scraping Costco item availability and pricing across multiple store locations in the United States. It includes an API server for on-demand requests and a daily automation script.

## Project Overview

The project consists of three main components:
1.  **API Server (`costco-server.js`)**: An Express-based server that exposes an endpoint to fetch item availability for a specific zip code. It handles warehouse resolution (finding the nearest Costco store) and item searching.
2.  **Daily Scraper (`run-daily.js`)**: A CLI script that iterates through a list of zip codes (from `costcozipcodes.txt`), performs a search for a specific keyword (default: "juice"), and saves the results into a timestamped CSV file in the `results/` directory.
3.  **Scheduling Utility**: A macOS `launchd` configuration (`com.pressed.costcoscraper.plist`) and a helper script (`setup-schedule.sh`) to automate the daily scraper at 6:00 AM.

### Core Technologies
- **Node.js**: Runtime environment (using ESM modules).
- **Express**: Web framework for the API server.
- **Axios**: HTTP client for API requests.
- **Bright Data (Residential Proxies)**: Uses `https-proxy-agent` to route requests through residential proxies to avoid rate limiting and IP blocking.
- **dotenv**: For managing environment variables.

## Getting Started

### Prerequisites
- Node.js (v18 or higher recommended).
- A `.env` file containing the `PROXY_PASSWORD` for the Bright Data residential proxy.

### Installation
1.  Install dependencies:
    ```bash
    npm install
    ```
2.  Create a `.env` file:
    ```env
    PROXY_PASSWORD=your_bright_data_password
    ```

## Building and Running

### Commands
- **Start the API Server**:
  ```bash
  npm start
  ```
  The server runs on port `3847` by default. You can test it at: `http://localhost:3847/api/costco?keyword=juice&zipCode=90210`.

- **Run the Daily Scraper Manually**:
  ```bash
  npm run scrape
  ```
  Optionally, specify a keyword:
  ```bash
  node run-daily.js --keyword "kirkland water"
  ```

### Scheduling (macOS only)
To manage the daily 6:00 AM schedule:
- **Install/Update the schedule**: `./setup-schedule.sh install`
- **Check status**: `./setup-schedule.sh status`
- **Uninstall the schedule**: `./setup-schedule.sh uninstall`
- **View logs**: `tail -f results/scraper.log`

## Development Conventions

- **Proxying**: All requests to Costco APIs (`geocodeservice.costco.com`, `ecom-api.costco.com`, `search.costco.com`) must use the residential proxy configured in `costco-server.js`.
- **Politeness**: The daily scraper includes a 2-second delay (`DELAY_BETWEEN_STORES_MS`) between requests to different store locations.
- **Error Handling**: The daily scraper implements a retry mechanism (`MAX_RETRIES = 2`) for failed store lookups.
- **Data Output**: Scraped data is stored in `results/` as CSV files with the naming convention `costco-<keyword>-<date>.csv`.
