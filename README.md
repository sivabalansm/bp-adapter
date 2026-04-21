# bp-adapter

OpenAI-compatible API adapter for the Botpress Chat API. Drop-in replacement that lets any OpenAI SDK client talk to a Botpress bot — including tool calling (so you can use opencode or claude code with ADK!).

## Quick start

```bash
npm install
cp .env.example .env   # fill in your Botpress webhook ID
npm run dev
```

The server starts on `http://localhost:4000`. Point any OpenAI client at it:

```ts
import OpenAI from 'openai'

const client = new OpenAI({
  baseURL: 'http://localhost:4000/v1',
  apiKey: 'unused',
})

const res = await client.chat.completions.create({
  model: 'botpress',
  messages: [{ role: 'user', content: 'Hello' }],
})
```

## Environment variables

| Variable | Required | Description |
|---|---|---|
| `BOTPRESS_WEBHOOK_ID` | yes | Webhook ID from your Botpress bot |
| `BOTPRESS_ENCRYPTION_KEY` | no | Encryption key (if configured) |
| `PORT` | no | Server port (default `4000`) |
| `SESSION_TTL_MS` | no | Session TTL in ms (default `3600000`) |

## Scripts

```bash
npm run dev       # run with ts-node
npm run build     # compile TypeScript
npm start         # run compiled output
npm test          # run tests
```

## Project structure

```
src/
  routes/        # /v1/chat/completions, /v1/models
  services/      # Botpress Chat API client
  translators/   # OpenAI ↔ Botpress message format conversion
  session/       # Conversation session management
  middleware/    # Express middleware
bp-agent/        # ADK-based coding agent bot
```
