# 🤖 AI Crypto Degen Scanner

Real-time token scanner yang memantau token baru dari DexScreener, mendeteksi volume spike, filter honeypot, dan mengirim alert ke Telegram.

## Features

- 🔍 **Scan Token Baru** - Monitor token profiles, boosted tokens, dan trending dari DexScreener
- 📊 **Volume Spike Detection** - 5 algoritma deteksi: acceleration, hourly spike, historical comparison, buy pressure, momentum
- 💧 **Liquidity Filter** - Minimum $20K liquidity untuk filter token yang terlalu kecil
- 🛡️ **Honeypot Detection** - Multi-layer analysis + honeypot.is API untuk EVM chains
- 📱 **Telegram Alerts** - Real-time formatted alerts dengan semua data penting

## Quick Start

### 1. Install Dependencies

```bash
cd degen-scanner
npm install
```

### 2. Configure

Edit file `.env`:

```env
TELEGRAM_BOT_TOKEN=your_bot_token_here
TELEGRAM_CHAT_ID=647949978
MIN_LIQUIDITY=20000
VOLUME_SPIKE_MULTIPLIER=3
SCAN_INTERVAL_MS=30000
MIN_VOLUME_24H=10000
```

### 3. Run

```bash
npm start
```

## Configuration

| Variable | Default | Description |
|----------|---------|-------------|
| `TELEGRAM_BOT_TOKEN` | - | Token dari @BotFather |
| `TELEGRAM_CHAT_ID` | `647949978` | Chat ID untuk menerima alert |
| `MIN_LIQUIDITY` | `20000` | Minimum liquidity dalam USD |
| `VOLUME_SPIKE_MULTIPLIER` | `3` | Multiplier volume untuk dianggap spike (3x) |
| `SCAN_INTERVAL_MS` | `30000` | Interval scan (30 detik) |
| `MIN_VOLUME_24H` | `10000` | Minimum 24h volume dalam USD |

## Architecture

```
┌─────────────────┐     ┌──────────────────┐     ┌───────────────────┐
│  DexScreener    │────▶│ Volume Analyzer  │────▶│ Honeypot Detector │
│  Scanner        │     │ (5 Algorithms)   │     │ (Multi-layer)     │
└─────────────────┘     └──────────────────┘     └───────────────────┘
                                                          │
                                                          ▼
                                                 ┌───────────────────┐
                                                 │  Telegram Alert   │
                                                 │  (Formatted Msg)  │
                                                 └───────────────────┘
```

## Volume Analysis Signals

1. **VOLUME_ACCELERATION** - 5m volume projected > hourly rate by Nx
2. **HOURLY_SPIKE** - 1h volume > 24h hourly average by Nx
3. **HISTORICAL_SPIKE** - Current volume > recent scan average by Nx
4. **BUY_PRESSURE** - Buy/sell ratio > 2x in 5 minutes
5. **MOMENTUM** - Price up +5% in 5m with significant volume

## Honeypot Detection

- Liquidity/volume ratio analysis
- Buy/sell transaction pattern (zero sells = honeypot)
- Price impact anomalies
- Pair age check
- Social signals check
- honeypot.is API verification (EVM chains)

## Telegram Alert Format

```
🔥🔥 NEW SIGNAL: TOKEN
Token Name | CHAIN | DEX
━━━━━━━━━━━━━━━━━━━━

💰 Price: $0.001234
📊 Volume:
   5m: $5.2K
   1h: $45.3K
   24h: $120.5K

💧 Liquidity: $35.2K
📈 FDV: $1.2M

🎯 Signals (Score: 75/100):
   • 5m volume projects 4.2x hourly rate
   • Buy/Sell ratio 3.5x in last 5m

🟢 Safety: LOW
   ✅ No red flags detected

🔗 Links: DexScreener | Token
⏰ Pair Age: 2h
━━━━━━━━━━━━━━━━━━━━
⚠️ DYOR - Not financial advice
```

## How to Get Telegram Bot Token

1. Chat dengan @BotFather di Telegram
2. Send `/newbot`
3. Ikuti instruksi untuk nama bot
4. Copy token yang diberikan
5. Paste ke `.env` file

## How to Get Chat ID

1. Chat dengan bot kamu
2. Buka: `https://api.telegram.org/botYOUR_TOKEN/getUpdates`
3. Cari `"chat":{"id": YOUR_CHAT_ID}`

## Disclaimer

⚠️ **Tool ini hanya untuk educational purposes. DYOR (Do Your Own Research) sebelum trading. Bukan financial advice.**
