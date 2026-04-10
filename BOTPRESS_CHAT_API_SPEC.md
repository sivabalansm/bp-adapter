# Botpress Chat API - Complete Specification

## Base URL
```
https://chat.botpress.cloud/{webhookId}
```

## Authentication

### Method 1: Automatic (createUser)
Call `POST /users` without authentication to get a user key in response.

### Method 2: Manual (JWT Signing)
Sign your own JWT with HS256:
```javascript
const jwt = require('jsonwebtoken')
const xUserKey = jwt.sign(
  { id: YOUR_USER_ID },
  YOUR_ENCRYPTION_KEY,
  { algorithm: 'HS256' }
)
```

All authenticated requests require header:
```
x-user-key: {JWT_TOKEN}
```

---

## Endpoints

### 1. CREATE USER
**Endpoint:** `POST /users`
**Auth:** None (only endpoint without auth)
**Description:** Creates a new user and returns a user key

**Request Body:**
```json
{
  "name": "string (optional)",
  "pictureUrl": "string (optional)",
  "profile": "string (optional, max 1000 chars)",
  "id": "string (optional)"
}
```

**Response (201):**
```json
{
  "user": {
    "id": "string",
    "name": "string",
    "pictureUrl": "string",
    "profile": "string",
    "createdAt": "ISO 8601 datetime",
    "updatedAt": "ISO 8601 datetime"
  },
  "key": "string (JWT token)"
}
```

---

### 2. GET OR CREATE USER
**Endpoint:** `POST /users/get-or-create`
**Auth:** Required (x-user-key header)
**Description:** Get or create a user (use this with manual auth instead of createUser)

**Request Body:**
```json
{
  "name": "string (optional)",
  "pictureUrl": "string (optional)",
  "profile": "string (optional, max 1000 chars)"
}
```

**Response (201):**
```json
{
  "user": {
    "id": "string",
    "name": "string",
    "pictureUrl": "string",
    "profile": "string",
    "createdAt": "ISO 8601 datetime",
    "updatedAt": "ISO 8601 datetime"
  }
}
```

---

### 3. CREATE CONVERSATION
**Endpoint:** `POST /conversations`
**Auth:** Required (x-user-key header)
**Description:** Creates a new conversation

**Request Body:**
```json
{
  "id": "string (optional)"
}
```

**Response (201):**
```json
{
  "conversation": {
    "id": "string",
    "createdAt": "ISO 8601 datetime",
    "updatedAt": "ISO 8601 datetime"
  }
}
```

---

### 4. CREATE MESSAGE
**Endpoint:** `POST /messages`
**Auth:** Required (x-user-key header)
**Description:** Send a message to a conversation

**Request Body:**
```json
{
  "conversationId": "string (required)",
  "payload": {
    // One of the following message types:
    
    // TEXT MESSAGE
    {
      "type": "text",
      "text": "string (required, min 1 char)"
    },
    
    // MARKDOWN MESSAGE
    {
      "type": "markdown",
      "markdown": "string (required, min 1 char)"
    },
    
    // IMAGE MESSAGE
    {
      "type": "image",
      "imageUrl": "string (required, min 1 char)"
    },
    
    // AUDIO MESSAGE
    {
      "type": "audio",
      "audioUrl": "string (required, min 1 char)"
    },
    
    // VIDEO MESSAGE
    {
      "type": "video",
      "videoUrl": "string (required, min 1 char)"
    },
    
    // FILE MESSAGE
    {
      "type": "file",
      "fileUrl": "string (required, min 1 char)",
      "title": "string (required, min 1 char)"
    },
    
    // LOCATION MESSAGE
    {
      "type": "location",
      "latitude": "number (required)",
      "longitude": "number (required)",
      "address": "string (optional)",
      "title": "string (optional)"
    },
    
    // CHOICE MESSAGE (radio buttons)
    {
      "type": "choice",
      "text": "string (required, min 1 char)",
      "options": [
        {
          "label": "string (required, min 1 char)",
          "value": "string (required, min 1 char)"
        }
      ]
    },
    
    // DROPDOWN MESSAGE
    {
      "type": "dropdown",
      "text": "string (required, min 1 char)",
      "options": [
        {
          "label": "string (required, min 1 char)",
          "value": "string (required, min 1 char)"
        }
      ]
    },
    
    // CARD MESSAGE
    {
      "type": "card",
      "title": "string (required, min 1 char)",
      "subtitle": "string (optional, min 1 char)",
      "imageUrl": "string (optional, min 1 char)",
      "actions": [
        {
          "action": "postback" | "url" | "say",
          "label": "string (required, min 1 char)",
          "value": "string (required, min 1 char)"
        }
      ]
    },
    
    // CAROUSEL MESSAGE
    {
      "type": "carousel",
      "items": [
        {
          "title": "string (required, min 1 char)",
          "subtitle": "string (optional, min 1 char)",
          "imageUrl": "string (optional, min 1 char)",
          "actions": [
            {
              "action": "postback" | "url" | "say",
              "label": "string (required, min 1 char)",
              "value": "string (required, min 1 char)"
            }
          ]
        }
      ]
    }
  }
}
```

**Response (201):**
```json
{
  "message": {
    "id": "string",
    "createdAt": "ISO 8601 datetime",
    "payload": { /* same structure as request */ },
    "userId": "string",
    "conversationId": "string"
  }
}
```

---

### 5. LIST MESSAGES
**Endpoint:** `GET /conversations/{conversationId}/messages`
**Auth:** Required (x-user-key header)
**Description:** Retrieve all messages in a conversation

**Query Parameters:**
```
nextToken: string (optional) - pagination token from previous response
```

**Response (200):**
```json
{
  "messages": [
    {
      "id": "string",
      "createdAt": "ISO 8601 datetime",
      "payload": { /* message payload */ },
      "userId": "string",
      "conversationId": "string"
    }
  ],
  "meta": {
    "nextToken": "string (optional) - use for next page"
  }
}
```

---

### 6. LISTEN CONVERSATION (SSE Stream)
**Endpoint:** `GET /conversations/{id}/listen`
**Auth:** Required (x-user-key header)
**Description:** Opens a Server-Sent Events stream for real-time messages and events

**Response:** SSE stream with events

**Event Types:**

#### message_created
```json
{
  "type": "message_created",
  "id": "string",
  "createdAt": "ISO 8601 datetime",
  "payload": { /* message payload */ },
  "userId": "string",
  "conversationId": "string"
}
```

#### event_created
```json
{
  "type": "event_created",
  "id": "string",
  "createdAt": "ISO 8601 datetime",
  "type": "string (event type)",
  "payload": { /* event-specific data */ },
  "conversationId": "string"
}
```

---

## Official JavaScript Client (@botpress/chat)

### Installation
```bash
npm install @botpress/chat
```

### Basic Usage

```typescript
import * as chat from '@botpress/chat'

// Connect to the Chat API
const client = await chat.Client.connect({ webhookId: 'YOUR_WEBHOOK_ID' })

// Create a conversation
const { conversation } = await client.createConversation({})

// Send a message
await client.createMessage({
  conversationId: conversation.id,
  payload: {
    type: 'text',
    text: 'hello world',
  },
})

// List messages
const { messages } = await client.listMessages({
  conversationId: conversation.id,
})

// Listen for real-time events
const listener = await client.listenConversation({
  id: conversation.id,
})

listener.on('message_created', (event) => {
  console.log('New message:', event)
})

listener.on('error', (err) => {
  console.error('Connection lost:', err)
})
```

### Client API Surface

```typescript
// Client.connect(options)
// - webhookId: string (required)
// - userId?: string (for manual auth)
// - encryptionKey?: string (for manual auth)
// Returns: Promise<Client>

// client.createConversation(options)
// - id?: string
// Returns: Promise<{ conversation: Conversation }>

// client.createMessage(options)
// - conversationId: string
// - payload: MessagePayload
// Returns: Promise<{ message: Message }>

// client.listMessages(options)
// - conversationId: string
// - nextToken?: string
// Returns: Promise<{ messages: Message[], meta: { nextToken?: string } }>

// client.listenConversation(options)
// - id: string
// Returns: Promise<EventListener>

// EventListener methods
// - on(event: 'message_created' | 'event_created' | 'error', handler)
// - off(event: string, handler)
// - connect(): Promise<void>
```

### Waiting for Bot Response

**Option 1: Polling with listMessages**
```typescript
await client.createMessage({
  conversationId: conversation.id,
  payload: { type: 'text', text: 'hello' },
})

// Wait a bit for bot to respond
await new Promise(resolve => setTimeout(resolve, 2000))

// List messages and find bot's response
const { messages } = await client.listMessages({
  conversationId: conversation.id,
})

const botMessage = messages[messages.length - 1]
console.log('Bot response:', botMessage.payload)
```

**Option 2: SSE Stream (Recommended)**
```typescript
const listener = await client.listenConversation({
  id: conversation.id,
})

const botResponse = await new Promise((resolve) => {
  const onMessage = (event) => {
    if (event.userId !== client.user.id) {
      // Message from bot (not from current user)
      listener.off('message_created', onMessage)
      resolve(event)
    }
  }
  listener.on('message_created', onMessage)
})

console.log('Bot response:', botResponse.payload)
```

### Reconnection Handling

```typescript
const onDisconnection = async () => {
  try {
    await listener.connect()
    const { messages } = await client.listMessages({
      conversationId: conversation.id,
    })
    // Sync state with latest messages
  } catch (err) {
    console.error('Reconnection failed:', err)
    setTimeout(onDisconnection, 1000) // Retry with backoff
  }
}

listener.on('error', (err) => {
  console.error('Connection lost:', err)
  void onDisconnection()
})
```

---

## Key Implementation Notes

1. **Message Payload Size Limit:** 1 MB per request
2. **User ID Uniqueness:** User IDs must be unique within a webhook
3. **Conversation ID:** Can be auto-generated or provided by client
4. **SSE Stream:** Stays open until client disconnects or error occurs
5. **Pagination:** Use `meta.nextToken` from response for next page
6. **Manual Auth:** When using manual auth, use `getOrCreateUser` instead of `createUser`
7. **JWT Algorithm:** Always use HS256 for manual auth signing
8. **Client User Object:** After `Client.connect()`, access current user via `client.user`

