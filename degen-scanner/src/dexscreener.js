const axios = require('axios');
const config = require('./config');

class DexScreenerScanner {
  constructor() {
    this.baseUrl = config.dexscreener.baseUrl;
    this.seenPairs = new Set();
    this.previousVolumes = new Map(); // pairAddress -> { volume, timestamp }
  }

  /**
   * Fetch latest token profiles (newly created/boosted tokens)
   */
  async fetchLatestTokenProfiles() {
    try {
      const response = await axios.get(config.dexscreener.tokenProfilesUrl, {
        timeout: 10000,
      });
      return response.data || [];
    } catch (error) {
      console.error('[DexScreener] Error fetching token profiles:', error.message);
      return [];
    }
  }

  /**
   * Fetch boosted tokens (tokens with paid boosts - often new launches)
   */
  async fetchBoostedTokens() {
    try {
      const response = await axios.get(config.dexscreener.boostsUrl, {
        timeout: 10000,
      });
      return response.data || [];
    } catch (error) {
      console.error('[DexScreener] Error fetching boosted tokens:', error.message);
      return [];
    }
  }

  /**
   * Search pairs by token address
   */
  async searchPairsByToken(tokenAddress) {
    try {
      const response = await axios.get(
        `${this.baseUrl}/tokens/${tokenAddress}`,
        { timeout: 10000 }
      );
      return response.data?.pairs || [];
    } catch (error) {
      console.error(`[DexScreener] Error searching token ${tokenAddress}:`, error.message);
      return [];
    }
  }

  /**
   * Fetch pairs on specific chains (ethereum, solana, bsc, base, arbitrum)
   */
  async fetchNewPairs(chain = 'solana') {
    try {
      // Use search to find recently created pairs with high volume
      const response = await axios.get(
        `${this.baseUrl}/pairs/${chain}`,
        { timeout: 10000 }
      );
      return response.data?.pairs || [];
    } catch (error) {
      // Fallback: search for trending tokens
      return [];
    }
  }

  /**
   * Search for new/trending pairs across chains
   */
  async searchTrendingPairs(query = 'new') {
    try {
      const response = await axios.get(
        `${this.baseUrl}/search?q=${query}`,
        { timeout: 10000 }
      );
      return response.data?.pairs || [];
    } catch (error) {
      console.error('[DexScreener] Error searching pairs:', error.message);
      return [];
    }
  }

  /**
   * Main scan function - fetches new token pairs from multiple sources
   */
  async scanNewTokens() {
    console.log('[DexScreener] Scanning for new tokens...');
    const allPairs = [];

    // Source 1: Token profiles (new listings)
    const profiles = await this.fetchLatestTokenProfiles();
    for (const profile of profiles.slice(0, 10)) {
      if (profile.tokenAddress) {
        const pairs = await this.searchPairsByToken(profile.tokenAddress);
        allPairs.push(...pairs);
        await this._sleep(300); // Rate limiting
      }
    }

    // Source 2: Boosted tokens
    const boosted = await this.fetchBoostedTokens();
    for (const token of boosted.slice(0, 10)) {
      if (token.tokenAddress) {
        const pairs = await this.searchPairsByToken(token.tokenAddress);
        allPairs.push(...pairs);
        await this._sleep(300);
      }
    }

    // Source 3: Search trending
    const trending = await this.searchTrendingPairs('pump');
    allPairs.push(...trending);

    // Deduplicate by pairAddress
    const uniquePairs = this._deduplicatePairs(allPairs);

    console.log(`[DexScreener] Found ${uniquePairs.length} unique pairs`);
    return uniquePairs;
  }

  /**
   * Filter pairs by minimum liquidity
   */
  filterByLiquidity(pairs) {
    return pairs.filter((pair) => {
      const liquidity = pair.liquidity?.usd || 0;
      return liquidity >= config.scanner.minLiquidity;
    });
  }

  /**
   * Detect volume spikes - compare current volume with previous scan
   */
  detectVolumeSpikes(pairs) {
    const spikes = [];

    for (const pair of pairs) {
      const pairAddress = pair.pairAddress;
      const currentVolume = pair.volume?.h1 || 0;
      const volume5m = pair.volume?.m5 || 0;
      const volume24h = pair.volume?.h24 || 0;

      // Skip low volume tokens
      if (volume24h < config.scanner.minVolume24h) continue;

      const previous = this.previousVolumes.get(pairAddress);

      if (previous) {
        const timeDiff = (Date.now() - previous.timestamp) / 1000 / 60; // minutes
        const volumeChange = currentVolume / (previous.volume || 1);

        // Volume spike: current hourly volume is X times the previous
        if (volumeChange >= config.scanner.volumeSpikeMultiplier) {
          spikes.push({
            ...pair,
            _volumeChange: volumeChange.toFixed(2),
            _previousVolume: previous.volume,
            _timeDiffMinutes: timeDiff.toFixed(1),
          });
        }
      } else {
        // First time seeing this pair - check if 5m volume is unusually high
        // relative to hourly (indicates sudden spike)
        if (volume5m > 0 && currentVolume > 0) {
          const projectedHourly = volume5m * 12;
          if (projectedHourly > currentVolume * config.scanner.volumeSpikeMultiplier) {
            spikes.push({
              ...pair,
              _volumeChange: 'NEW_SPIKE',
              _previousVolume: 0,
              _timeDiffMinutes: '0',
            });
          }
        }
      }

      // Update stored volume
      this.previousVolumes.set(pairAddress, {
        volume: currentVolume,
        timestamp: Date.now(),
      });
    }

    return spikes;
  }

  /**
   * Mark pair as seen
   */
  markSeen(pairAddress) {
    this.seenPairs.add(pairAddress);
  }

  /**
   * Check if pair was already alerted
   */
  wasSeen(pairAddress) {
    return this.seenPairs.has(pairAddress);
  }

  _deduplicatePairs(pairs) {
    const seen = new Set();
    return pairs.filter((pair) => {
      if (!pair.pairAddress || seen.has(pair.pairAddress)) return false;
      seen.add(pair.pairAddress);
      return true;
    });
  }

  _sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

module.exports = DexScreenerScanner;
