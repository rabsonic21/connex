const config = require('./config');

class VolumeAnalyzer {
  constructor() {
    // Store historical volume snapshots: pairAddress -> [{ volume, timestamp }]
    this.history = new Map();
    this.maxHistoryPerPair = 20; // Keep last 20 snapshots per pair
  }

  /**
   * Analyze volume trend for a pair
   * Returns analysis object with spike detection results
   */
  analyze(pair) {
    const pairAddress = pair.pairAddress;
    const now = Date.now();

    const volumeData = {
      m5: pair.volume?.m5 || 0,
      h1: pair.volume?.h1 || 0,
      h6: pair.volume?.h6 || 0,
      h24: pair.volume?.h24 || 0,
    };

    const priceChange = {
      m5: pair.priceChange?.m5 || 0,
      h1: pair.priceChange?.h1 || 0,
      h6: pair.priceChange?.h6 || 0,
      h24: pair.priceChange?.h24 || 0,
    };

    const txns = {
      m5: pair.txns?.m5 || { buys: 0, sells: 0 },
      h1: pair.txns?.h1 || { buys: 0, sells: 0 },
      h24: pair.txns?.h24 || { buys: 0, sells: 0 },
    };

    // Store current snapshot
    this._addSnapshot(pairAddress, { volume: volumeData.h1, timestamp: now });

    // Run all spike detection algorithms
    const signals = [];

    // Signal 1: 5-minute volume projection vs hourly
    const projectedHourly = volumeData.m5 * 12;
    if (volumeData.h1 > 0 && projectedHourly > volumeData.h1 * config.scanner.volumeSpikeMultiplier) {
      signals.push({
        type: 'VOLUME_ACCELERATION',
        strength: (projectedHourly / volumeData.h1).toFixed(2),
        description: `5m volume projects ${(projectedHourly / volumeData.h1).toFixed(1)}x hourly rate`,
      });
    }

    // Signal 2: Hourly volume vs 24h average
    const avgHourlyFrom24h = volumeData.h24 / 24;
    if (avgHourlyFrom24h > 0 && volumeData.h1 > avgHourlyFrom24h * config.scanner.volumeSpikeMultiplier) {
      signals.push({
        type: 'HOURLY_SPIKE',
        strength: (volumeData.h1 / avgHourlyFrom24h).toFixed(2),
        description: `1h volume is ${(volumeData.h1 / avgHourlyFrom24h).toFixed(1)}x the 24h average`,
      });
    }

    // Signal 3: Historical comparison (if we have previous data)
    const history = this.history.get(pairAddress) || [];
    if (history.length >= 3) {
      const recentAvg = this._getAverageVolume(history.slice(-5, -1));
      if (recentAvg > 0 && volumeData.h1 > recentAvg * config.scanner.volumeSpikeMultiplier) {
        signals.push({
          type: 'HISTORICAL_SPIKE',
          strength: (volumeData.h1 / recentAvg).toFixed(2),
          description: `Volume ${(volumeData.h1 / recentAvg).toFixed(1)}x above recent average`,
        });
      }
    }

    // Signal 4: Buy pressure (more buys than sells)
    const buyRatio5m = txns.m5.buys / (txns.m5.sells || 1);
    const buyRatio1h = txns.h1.buys / (txns.h1.sells || 1);
    if (buyRatio5m > 2 && txns.m5.buys > 5) {
      signals.push({
        type: 'BUY_PRESSURE',
        strength: buyRatio5m.toFixed(2),
        description: `Buy/Sell ratio ${buyRatio5m.toFixed(1)}x in last 5m (${txns.m5.buys} buys vs ${txns.m5.sells} sells)`,
      });
    }

    // Signal 5: Price momentum + volume (price up with volume)
    if (priceChange.m5 > 5 && volumeData.m5 > 1000) {
      signals.push({
        type: 'MOMENTUM',
        strength: priceChange.m5.toFixed(2),
        description: `Price +${priceChange.m5.toFixed(1)}% in 5m with $${this._formatNumber(volumeData.m5)} volume`,
      });
    }

    // Calculate overall score (0-100)
    const score = this._calculateScore(signals, volumeData, txns, priceChange);

    return {
      pairAddress,
      symbol: pair.baseToken?.symbol || 'UNKNOWN',
      signals,
      score,
      volumeData,
      priceChange,
      txns,
      isSpike: signals.length >= 2 || score >= 60,
    };
  }

  /**
   * Calculate a degen score 0-100
   */
  _calculateScore(signals, volumeData, txns, priceChange) {
    let score = 0;

    // Base score from signal count and strength
    for (const signal of signals) {
      const strength = parseFloat(signal.strength);
      switch (signal.type) {
        case 'VOLUME_ACCELERATION':
          score += Math.min(25, strength * 5);
          break;
        case 'HOURLY_SPIKE':
          score += Math.min(20, strength * 4);
          break;
        case 'HISTORICAL_SPIKE':
          score += Math.min(20, strength * 5);
          break;
        case 'BUY_PRESSURE':
          score += Math.min(15, strength * 5);
          break;
        case 'MOMENTUM':
          score += Math.min(20, strength * 2);
          break;
      }
    }

    // Bonus for high absolute volume
    if (volumeData.h1 > 50000) score += 5;
    if (volumeData.h1 > 100000) score += 5;
    if (volumeData.h1 > 500000) score += 10;

    // Penalty for low transaction count (possible wash trading)
    const totalTxns1h = (txns.h1.buys || 0) + (txns.h1.sells || 0);
    if (totalTxns1h < 10) score -= 10;

    // Bonus for consistent price increase
    if (priceChange.m5 > 0 && priceChange.h1 > 0) score += 5;

    return Math.max(0, Math.min(100, Math.round(score)));
  }

  /**
   * Add a volume snapshot to history
   */
  _addSnapshot(pairAddress, snapshot) {
    if (!this.history.has(pairAddress)) {
      this.history.set(pairAddress, []);
    }
    const history = this.history.get(pairAddress);
    history.push(snapshot);

    // Trim old snapshots
    if (history.length > this.maxHistoryPerPair) {
      history.splice(0, history.length - this.maxHistoryPerPair);
    }
  }

  /**
   * Get average volume from snapshot array
   */
  _getAverageVolume(snapshots) {
    if (!snapshots || snapshots.length === 0) return 0;
    const sum = snapshots.reduce((acc, s) => acc + (s.volume || 0), 0);
    return sum / snapshots.length;
  }

  /**
   * Format number with K/M suffix
   */
  _formatNumber(num) {
    if (num >= 1000000) return (num / 1000000).toFixed(1) + 'M';
    if (num >= 1000) return (num / 1000).toFixed(1) + 'K';
    return num.toFixed(0);
  }

  /**
   * Clean up old data (pairs not seen in last hour)
   */
  cleanup() {
    const oneHourAgo = Date.now() - 60 * 60 * 1000;
    for (const [pairAddress, history] of this.history.entries()) {
      const lastEntry = history[history.length - 1];
      if (lastEntry && lastEntry.timestamp < oneHourAgo) {
        this.history.delete(pairAddress);
      }
    }
  }
}

module.exports = VolumeAnalyzer;
