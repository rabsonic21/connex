const DexScreenerScanner = require('./dexscreener');
const VolumeAnalyzer = require('./volume-analyzer');
const HoneypotDetector = require('./honeypot-detector');
const TelegramAlert = require('./telegram');
const config = require('./config');

class DegenScanner {
  constructor() {
    this.dexscreener = new DexScreenerScanner();
    this.volumeAnalyzer = new VolumeAnalyzer();
    this.honeypotDetector = new HoneypotDetector();
    this.telegram = new TelegramAlert();
    this.isRunning = false;
    this.scanCount = 0;
    this.alertCount = 0;
  }

  /**
   * Start the scanner
   */
  async start() {
    console.log('='.repeat(50));
    console.log('🚀 DEGEN SCANNER v1.0');
    console.log('='.repeat(50));
    console.log(`Config:`);
    console.log(`  Min Liquidity: $${config.scanner.minLiquidity.toLocaleString()}`);
    console.log(`  Volume Spike: ${config.scanner.volumeSpikeMultiplier}x`);
    console.log(`  Scan Interval: ${config.scanner.scanIntervalMs / 1000}s`);
    console.log(`  Min 24h Volume: $${config.scanner.minVolume24h.toLocaleString()}`);
    console.log('='.repeat(50));

    this.isRunning = true;

    // Send startup notification
    await this.telegram.sendStartup();

    // Run first scan immediately
    await this.scan();

    // Schedule recurring scans
    this.interval = setInterval(async () => {
      if (this.isRunning) {
        await this.scan();
      }
    }, config.scanner.scanIntervalMs);

    // Cleanup old data every 10 minutes
    this.cleanupInterval = setInterval(() => {
      this.volumeAnalyzer.cleanup();
    }, 10 * 60 * 1000);

    console.log(`\n✅ Scanner started. Scanning every ${config.scanner.scanIntervalMs / 1000}s...`);
    console.log('Press Ctrl+C to stop.\n');
  }

  /**
   * Single scan cycle
   */
  async scan() {
    this.scanCount++;
    const startTime = Date.now();
    console.log(`\n[Scan #${this.scanCount}] Starting at ${new Date().toISOString()}`);

    try {
      // Step 1: Fetch new tokens from DexScreener
      const allPairs = await this.dexscreener.scanNewTokens();

      if (allPairs.length === 0) {
        console.log('[Scan] No pairs found this cycle');
        return;
      }

      // Step 2: Filter by minimum liquidity ($20k)
      const liquidPairs = this.dexscreener.filterByLiquidity(allPairs);
      console.log(`[Scan] ${liquidPairs.length}/${allPairs.length} pairs meet liquidity threshold ($${config.scanner.minLiquidity.toLocaleString()})`);

      if (liquidPairs.length === 0) return;

      // Step 3: Analyze volume for spikes
      const analysisResults = [];
      for (const pair of liquidPairs) {
        const analysis = this.volumeAnalyzer.analyze(pair);
        if (analysis.isSpike) {
          analysisResults.push({ pair, analysis });
        }
      }

      console.log(`[Scan] ${analysisResults.length} pairs showing volume spikes`);

      // Step 4: Honeypot check & send alerts for qualifying pairs
      for (const { pair, analysis } of analysisResults) {
        // Skip if already alerted
        if (this.dexscreener.wasSeen(pair.pairAddress)) {
          continue;
        }

        // Step 5: Check for honeypot
        const honeypotResult = await this.honeypotDetector.check(pair);

        // Skip confirmed honeypots
        if (honeypotResult.isHoneypot) {
          console.log(`[Scan] ❌ Skipped ${pair.baseToken?.symbol || 'UNKNOWN'} - ${honeypotResult.riskLevel} risk (honeypot)`);
          this.dexscreener.markSeen(pair.pairAddress);
          continue;
        }

        // Step 6: Send Telegram alert
        console.log(`[Scan] 🔥 ALERT: ${pair.baseToken?.symbol} | Score: ${analysis.score} | Liquidity: $${(pair.liquidity?.usd || 0).toLocaleString()}`);

        await this.telegram.sendTokenAlert(pair, analysis, honeypotResult);
        this.dexscreener.markSeen(pair.pairAddress);
        this.alertCount++;

        // Rate limit Telegram messages
        await this._sleep(1000);
      }

      const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
      console.log(`[Scan #${this.scanCount}] Complete in ${elapsed}s | Total alerts sent: ${this.alertCount}`);

    } catch (error) {
      console.error(`[Scan] Error:`, error.message);
    }
  }

  /**
   * Stop the scanner
   */
  stop() {
    this.isRunning = false;
    if (this.interval) clearInterval(this.interval);
    if (this.cleanupInterval) clearInterval(this.cleanupInterval);
    console.log('\n🛑 Scanner stopped.');
  }

  _sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

// Main entry point
const scanner = new DegenScanner();

// Graceful shutdown
process.on('SIGINT', () => {
  scanner.stop();
  process.exit(0);
});

process.on('SIGTERM', () => {
  scanner.stop();
  process.exit(0);
});

// Start scanning
scanner.start().catch((error) => {
  console.error('Fatal error:', error);
  process.exit(1);
});
