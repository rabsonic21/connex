const axios = require('axios');
const config = require('./config');

class TelegramAlert {
  constructor() {
    this.botToken = config.telegram.botToken;
    this.chatId = config.telegram.chatId;
    this.baseUrl = `https://api.telegram.org/bot${this.botToken}`;
    this.messageQueue = [];
    this.isSending = false;
  }

  /**
   * Send a formatted token alert to Telegram
   */
  async sendTokenAlert(pair, volumeAnalysis, honeypotResult) {
    const message = this._formatAlertMessage(pair, volumeAnalysis, honeypotResult);
    return this._sendMessage(message);
  }

  /**
   * Send scanner status update
   */
  async sendStatusUpdate(message) {
    const formatted = `🤖 *DEGEN SCANNER STATUS*\n\n${message}`;
    return this._sendMessage(formatted);
  }

  /**
   * Send startup notification
   */
  async sendStartup() {
    const message = `🚀 *DEGEN SCANNER ACTIVE*\n\n` +
      `⚙️ Config:\n` +
      `• Min Liquidity: $${config.scanner.minLiquidity.toLocaleString()}\n` +
      `• Volume Spike: ${config.scanner.volumeSpikeMultiplier}x\n` +
      `• Scan Interval: ${config.scanner.scanIntervalMs / 1000}s\n` +
      `• Min 24h Volume: $${config.scanner.minVolume24h.toLocaleString()}\n\n` +
      `🔍 Scanning DexScreener for gems...`;
    return this._sendMessage(message);
  }

  /**
   * Format the alert message with all relevant data
   */
  _formatAlertMessage(pair, volumeAnalysis, honeypotResult) {
    const symbol = pair.baseToken?.symbol || 'UNKNOWN';
    const name = pair.baseToken?.name || 'Unknown Token';
    const chain = (pair.chainId || 'unknown').toUpperCase();
    const dex = pair.dexId || 'unknown';
    const pairAddress = pair.pairAddress || '';

    // Header with risk emoji
    const riskEmoji = this._getRiskEmoji(honeypotResult.riskLevel);
    const scoreEmoji = this._getScoreEmoji(volumeAnalysis.score);

    let msg = `${scoreEmoji} *NEW SIGNAL: ${symbol}*\n`;
    msg += `${name} | ${chain} | ${dex}\n`;
    msg += `━━━━━━━━━━━━━━━━━━━━\n\n`;

    // Price & Volume
    msg += `💰 *Price:* $${this._formatPrice(pair.priceUsd)}\n`;
    msg += `📊 *Volume:*\n`;
    msg += `   5m: $${this._fmt(pair.volume?.m5 || 0)}\n`;
    msg += `   1h: $${this._fmt(pair.volume?.h1 || 0)}\n`;
    msg += `   24h: $${this._fmt(pair.volume?.h24 || 0)}\n\n`;

    // Liquidity & Market Cap
    msg += `💧 *Liquidity:* $${this._fmt(pair.liquidity?.usd || 0)}\n`;
    if (pair.fdv) msg += `📈 *FDV:* $${this._fmt(pair.fdv)}\n`;
    msg += `\n`;

    // Price Changes
    msg += `📉 *Price Change:*\n`;
    msg += `   5m: ${this._formatPct(pair.priceChange?.m5)}`;
    msg += ` | 1h: ${this._formatPct(pair.priceChange?.h1)}`;
    msg += ` | 24h: ${this._formatPct(pair.priceChange?.h24)}\n\n`;

    // Transactions
    const txns = pair.txns || {};
    msg += `🔄 *Transactions:*\n`;
    msg += `   5m: ${txns.m5?.buys || 0}B / ${txns.m5?.sells || 0}S\n`;
    msg += `   1h: ${txns.h1?.buys || 0}B / ${txns.h1?.sells || 0}S\n`;
    msg += `   24h: ${txns.h24?.buys || 0}B / ${txns.h24?.sells || 0}S\n\n`;

    // Volume Analysis Signals
    if (volumeAnalysis.signals.length > 0) {
      msg += `🎯 *Signals (Score: ${volumeAnalysis.score}/100):*\n`;
      for (const signal of volumeAnalysis.signals) {
        msg += `   • ${signal.description}\n`;
      }
      msg += `\n`;
    }

    // Honeypot Check
    msg += `${riskEmoji} *Safety: ${honeypotResult.riskLevel}*\n`;
    if (honeypotResult.warnings.length > 0) {
      for (const warning of honeypotResult.warnings.slice(0, 5)) {
        msg += `   ${warning}\n`;
      }
    } else {
      msg += `   ✅ No red flags detected\n`;
    }
    msg += `\n`;

    // Links
    msg += `🔗 *Links:*\n`;
    msg += `[DexScreener](https://dexscreener.com/${pair.chainId}/${pairAddress})`;
    if (pair.baseToken?.address) {
      msg += ` | [Token](https://dexscreener.com/${pair.chainId}/${pair.baseToken.address})`;
    }
    msg += `\n\n`;

    // Pair age
    if (pair.pairCreatedAt) {
      const age = this._formatAge(pair.pairCreatedAt);
      msg += `⏰ Pair Age: ${age}\n`;
    }

    msg += `━━━━━━━━━━━━━━━━━━━━\n`;
    msg += `⚠️ _DYOR - Not financial advice_`;

    return msg;
  }

  /**
   * Send message via Telegram Bot API
   */
  async _sendMessage(text) {
    try {
      const response = await axios.post(`${this.baseUrl}/sendMessage`, {
        chat_id: this.chatId,
        text: text,
        parse_mode: 'Markdown',
        disable_web_page_preview: true,
      }, { timeout: 10000 });

      if (response.data?.ok) {
        console.log('[Telegram] Alert sent successfully');
        return true;
      } else {
        console.error('[Telegram] Failed to send:', response.data);
        return false;
      }
    } catch (error) {
      console.error('[Telegram] Error sending message:', error.message);
      // If Markdown fails, try without parse_mode
      try {
        const plainText = text.replace(/[*_`\[\]()~>#+\-=|{}.!]/g, '');
        await axios.post(`${this.baseUrl}/sendMessage`, {
          chat_id: this.chatId,
          text: plainText,
          disable_web_page_preview: true,
        }, { timeout: 10000 });
        return true;
      } catch (retryError) {
        console.error('[Telegram] Retry also failed:', retryError.message);
        return false;
      }
    }
  }

  _getRiskEmoji(riskLevel) {
    switch (riskLevel) {
      case 'CRITICAL': return '🚨';
      case 'HIGH': return '🔴';
      case 'MEDIUM': return '🟡';
      case 'LOW': return '🟢';
      default: return '⚪';
    }
  }

  _getScoreEmoji(score) {
    if (score >= 80) return '🔥🔥🔥';
    if (score >= 60) return '🔥🔥';
    if (score >= 40) return '🔥';
    return '📡';
  }

  _formatPrice(price) {
    if (!price) return '0';
    const num = parseFloat(price);
    if (num < 0.000001) return num.toExponential(2);
    if (num < 0.01) return num.toFixed(6);
    if (num < 1) return num.toFixed(4);
    return num.toFixed(2);
  }

  _fmt(num) {
    if (num >= 1000000) return (num / 1000000).toFixed(1) + 'M';
    if (num >= 1000) return (num / 1000).toFixed(1) + 'K';
    return num.toFixed(0);
  }

  _formatPct(pct) {
    if (!pct) return '0%';
    const emoji = pct > 0 ? '🟢' : '🔴';
    return `${emoji}${pct > 0 ? '+' : ''}${pct.toFixed(1)}%`;
  }

  _formatAge(createdAt) {
    const ageMs = Date.now() - createdAt;
    const hours = Math.floor(ageMs / (1000 * 60 * 60));
    const days = Math.floor(hours / 24);

    if (days > 0) return `${days}d ${hours % 24}h`;
    if (hours > 0) return `${hours}h`;
    const minutes = Math.floor(ageMs / (1000 * 60));
    return `${minutes}m`;
  }
}

module.exports = TelegramAlert;
