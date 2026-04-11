import { z, defineConfig } from '@botpress/runtime';

export default defineConfig({
    name: 'bp-adapter',
    description: 'A coding agent that bridges OpenAI tool-calling protocol via bp-adapter',

    defaultModels: {
        autonomous: "anthropic:claude-opus-4-6",
        zai: "anthropic:claude-opus-4-6",
    },

    bot: {
        state: z.object({}),
    },

    user: {
        state: z.object({}),
    },

    dependencies: { "integrations": { "chat": { "version": "chat@0.7.3", "enabled": true }, "webhook": { "version": "webhook@1.1.5", "enabled": true }, "webchat": { "version": "webchat@0.3.0", "enabled": true } } },
});
