require('dotenv').config();

module.exports = {
  telegram: {
    botToken: process.env.TELEGRAM_BOT_TOKEN || '123456:ABCDEF',
    chatId: process.env.TELEGRAM_CHAT_ID || '647949978',
  },
  scanner: {
    minLiquidity: Number(process.env.MIN_LIQUIDITY) || 20000,
    volumeSpikeMultiplier: Number(process.env.VOLUME_SPIKE_MULTIPLIER) || 3,
    scanIntervalMs: Number(process.env.SCAN_INTERVAL_MS) || 30000,
    minVolume24h: Number(process.env.MIN_VOLUME_24H) || 10000,
  },
  dexscreener: {
    baseUrl: 'https://api.dexscreener.com/latest/dex',
    tokenProfilesUrl: 'https://api.dexscreener.com/token-profiles/latest/v1',
    boostsUrl: 'https://api.dexscreener.com/token-boosts/latest/v1',
  },
};
