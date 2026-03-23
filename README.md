# Patent Search Mapper

A chat application that maps company patent portfolios across technology areas using Claude AI and the EPO Open Patent Services (OPS) database.

## What it does

1. You provide a list of companies and a technology breakdown
2. Claude asks how to build the search strings (CPC classes, keywords, or hybrid)
3. Claude proposes search strings for each technology area and confirms with you
4. The app searches Lens.org for each company × technology area combination
5. Results are displayed in a color-coded matrix showing patent counts

## Setup

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment variables

Copy the example file and fill in your API keys:

```bash
cp .env.local.example .env.local
```

- **ANTHROPIC_API_KEY**: Get from [console.anthropic.com](https://console.anthropic.com)
- **EPO_CONSUMER_KEY** + **EPO_CONSUMER_SECRET**: Register at [developers.epo.org](https://developers.epo.org), create an app, and copy the consumer key and secret. Free tier allows 500 requests/hour.

### 3. Run the development server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Usage

Start by typing something like:

> "Analyze Tesla, BYD, and Volkswagen across these technology areas: Battery management, EV charging, Power electronics"

Claude will:
1. Confirm the companies and technology breakdown
2. Ask whether to use CPC classes, keywords, or a hybrid approach
3. Propose specific CPC codes or keywords for each technology area
4. Run the searches after your confirmation
5. Show results in the live matrix panel on the right

## Tech stack

- **Next.js 15** (App Router) — frontend + API routes
- **Claude claude-opus-4-6** — conversation, search string generation, results analysis
- **EPO Open Patent Services (OPS)** — patent search database (OAuth 2.0)
- **Tailwind CSS** — styling
- **TypeScript** — type safety

## Architecture

```
app/
├── page.tsx              # Chat UI with split-panel results table
├── api/chat/route.ts     # Streaming SSE route: Claude agentic loop + Lens.org tool calls
lib/
└── epo-api.ts            # EPO OPS patent search client (OAuth + CQL queries)
```

The API route runs a full Claude agentic loop with streaming:
- Text tokens are streamed to the frontend in real-time via SSE
- When Claude calls `search_patents`, the app queries Lens.org and streams progress
- The frontend maintains the full conversation history for multi-turn context
