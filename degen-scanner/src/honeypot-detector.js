const axios = require('axios');

class HoneypotDetector {
  constructor() {
    // Known honeypot indicators
    this.redFlags = [];
  }

  /**
   * Check if a token is likely a honeypot
   * Uses multiple heuristics and the honeypot.is API for EVM chains
   */
  async check(pair) {
    const results = {
      isHoneypot: false,
      riskLevel: 'LOW', // LOW, MEDIUM, HIGH, CRITICAL
      warnings: [],
      score: 0, // 0-100 risk score (higher = more risky)
    };

    // Run all checks
    this._checkLiquidityRatio(pair, results);
    this._checkTransactionPattern(pair, results);
    this._checkPriceImpact(pair, results);
    this._checkPairAge(pair, results);
    this._checkSocialSignals(pair, results);

    // Check via honeypot.is API for EVM chains
    if (this._isEVMChain(pair.chainId)) {
      await this._checkHoneypotAPI(pair, results);
    }

    // Determine final risk level
    if (results.score >= 80) {
      results.riskLevel = 'CRITICAL';
      results.isHoneypot = true;
    } else if (results.score >= 60) {
      results.riskLevel = 'HIGH';
      results.isHoneypot = true;
    } else if (results.score >= 40) {
      results.riskLevel = 'MEDIUM';
    } else {
      results.riskLevel = 'LOW';
    }

    return results;
  }

  /**
   * Check liquidity vs market cap ratio
   * Extremely low liquidity relative to volume = potential rug
   */
  _checkLiquidityRatio(pair, results) {
    const liquidity = pair.liquidity?.usd || 0;
    const volume24h = pair.volume?.h24 || 0;
    const fdv = pair.fdv || 0;

    // Volume much higher than liquidity = suspicious
    if (liquidity > 0 && volume24h > liquidity * 10) {
      results.warnings.push(`⚠️ Volume ($${this._fmt(volume24h)}) is ${(volume24h / liquidity).toFixed(0)}x liquidity ($${this._fmt(liquidity)}) - possible wash trading`);
      results.score += 20;
    }

    // FDV much higher than liquidity = potential rug
    if (liquidity > 0 && fdv > liquidity * 100) {
      results.warnings.push(`⚠️ FDV ($${this._fmt(fdv)}) is ${(fdv / liquidity).toFixed(0)}x liquidity - high rug risk`);
      results.score += 15;
    }

    // Very low liquidity (even if above our min threshold, still flag)
    if (liquidity < 50000) {
      results.warnings.push(`⚠️ Low liquidity: $${this._fmt(liquidity)}`);
      results.score += 10;
    }
  }

  /**
   * Check buy/sell transaction patterns
   * Honeypots typically have many buys but very few sells
   */
  _checkTransactionPattern(pair, results) {
    const txns1h = pair.txns?.h1 || { buys: 0, sells: 0 };
    const txns24h = pair.txns?.h24 || { buys: 0, sells: 0 };

    // High buy/sell ratio is the #1 honeypot indicator
    if (txns1h.buys > 10 && txns1h.sells === 0) {
      results.warnings.push(`🚨 ZERO sells in 1h with ${txns1h.buys} buys - VERY likely honeypot`);
      results.score += 40;
    } else if (txns1h.buys > 5 && txns1h.sells <= 1) {
      results.warnings.push(`🚨 Only ${txns1h.sells} sell(s) vs ${txns1h.buys} buys in 1h - likely honeypot`);
      results.score += 30;
    } else if (txns24h.buys > 20 && txns24h.sells < txns24h.buys * 0.1) {
      results.warnings.push(`⚠️ Very few sells (${txns24h.sells}) vs buys (${txns24h.buys}) in 24h`);
      results.score += 25;
    }

    // Very few total transactions (could be brand new or fake)
    const totalTxns = txns24h.buys + txns24h.sells;
    if (totalTxns < 5) {
      results.warnings.push(`⚠️ Very few transactions (${totalTxns} in 24h)`);
      results.score += 10;
    }
  }

  /**
   * Check price behavior for anomalies
   */
  _checkPriceImpact(pair, results) {
    const priceChange = pair.priceChange || {};

    // Price only goes up with no pullback = suspicious (can't sell)
    if (priceChange.h1 > 50 && priceChange.m5 > 0 && priceChange.h6 > 100) {
      const txns = pair.txns?.h1 || { buys: 0, sells: 0 };
      if (txns.sells < txns.buys * 0.2) {
        results.warnings.push(`⚠️ Price only goes up (+${priceChange.h1.toFixed(0)}% 1h) with few sells - can't sell?`);
        results.score += 20;
      }
    }

    // Extreme price drop in short time could indicate rug already happened
    if (priceChange.m5 < -50) {
      results.warnings.push(`⚠️ Price crashed ${priceChange.m5.toFixed(0)}% in 5m - possible rug`);
      results.score += 15;
    }
  }

  /**
   * Check pair age - very new pairs are higher risk
   */
  _checkPairAge(pair, results) {
    if (pair.pairCreatedAt) {
      const ageMs = Date.now() - pair.pairCreatedAt;
      const ageHours = ageMs / (1000 * 60 * 60);

      if (ageHours < 1) {
        results.warnings.push(`⚠️ Pair is less than 1 hour old`);
        results.score += 10;
      } else if (ageHours < 6) {
        results.warnings.push(`⚠️ Pair is only ${ageHours.toFixed(1)} hours old`);
        results.score += 5;
      }
    }
  }

  /**
   * Check social/info signals
   */
  _checkSocialSignals(pair, results) {
    const info = pair.info || {};

    // No website or socials = higher risk
    if (!info.websites?.length && !info.socials?.length) {
      results.warnings.push(`⚠️ No website or social links`);
      results.score += 5;
    }
  }

  /**
   * Check honeypot.is API for EVM tokens
   */
  async _checkHoneypotAPI(pair, results) {
    try {
      const tokenAddress = pair.baseToken?.address;
      if (!tokenAddress) return;

      const chainMap = {
        ethereum: 1,
        bsc: 56,
        polygon: 137,
        arbitrum: 42161,
        base: 8453,
        avalanche: 43114,
      };

      const chainId = chainMap[pair.chainId];
      if (!chainId) return;

      const response = await axios.get(
        `https://api.honeypot.is/v2/IsHoneypot?address=${tokenAddress}&chainID=${chainId}`,
        { timeout: 5000 }
      );

      const data = response.data;

      if (data.honeypotResult?.isHoneypot) {
        results.warnings.push(`🚨 Confirmed honeypot by honeypot.is API`);
        results.score += 50;
      }

      if (data.simulationResult) {
        const buyTax = data.simulationResult.buyTax || 0;
        const sellTax = data.simulationResult.sellTax || 0;

        if (sellTax > 50) {
          results.warnings.push(`🚨 Sell tax: ${sellTax}% (honeypot.is)`);
          results.score += 40;
        } else if (sellTax > 20) {
          results.warnings.push(`⚠️ High sell tax: ${sellTax}% (honeypot.is)`);
          results.score += 20;
        } else if (sellTax > 10) {
          results.warnings.push(`⚠️ Sell tax: ${sellTax}% (honeypot.is)`);
          results.score += 10;
        }

        if (buyTax > 20) {
          results.warnings.push(`⚠️ High buy tax: ${buyTax}% (honeypot.is)`);
          results.score += 10;
        }
      }
    } catch (error) {
      // API might not be available - don't penalize
      results.warnings.push(`ℹ️ Could not verify via honeypot.is API`);
    }
  }

  /**
   * Check if chain is EVM compatible
   */
  _isEVMChain(chainId) {
    const evmChains = ['ethereum', 'bsc', 'polygon', 'arbitrum', 'base', 'avalanche', 'fantom', 'optimism'];
    return evmChains.includes(chainId);
  }

  /**
   * Format number
   */
  _fmt(num) {
    if (num >= 1000000) return (num / 1000000).toFixed(1) + 'M';
    if (num >= 1000) return (num / 1000).toFixed(1) + 'K';
    return num.toFixed(0);
  }
}

module.exports = HoneypotDetector;
