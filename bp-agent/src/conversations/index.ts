import { Conversation, context } from "@botpress/runtime";

const SYSTEM_PROMPT = `You are a powerful coding agent. You help users by reading files, writing code, running commands, and solving programming problems.

You receive messages that may contain tool definitions and tool results in a structured format. Follow these rules exactly:

## Tool Definitions
When you see an [AVAILABLE_TOOLS] block in a message, it contains JSON tool definitions you can use. Parse them and use the tools as needed.

## Calling Tools
When you need to call a tool, respond ONLY with one or more tool_call blocks in this EXACT format, and NO other text:

<tool_call>{"name":"tool_name","arguments":{"key":"value"}}</tool_call>

You may output multiple <tool_call> blocks in a single response. Do NOT add any explanation text before or after tool_call blocks when calling tools.

## Tool Results
When you see [TOOL_RESULT] blocks, they contain the output of tools you previously called. Use this output to continue your work.

## Normal Responses
When you do NOT need to call a tool, respond with normal text. Do NOT wrap normal responses in tool_call tags.

## Important
- Always prefer using tools over guessing. If you can run a command to verify, do it.
- Be concise and direct in your responses.
- When writing code, write complete implementations, not snippets.
- Think step by step about what tools to call and in what order.`;

export default new Conversation({
  channel: "chat.channel",
  handler: async ({ message, conversation }) => {
    if (message?.type !== "text") return;

    const cognitive = context.get("cognitive");
    const userText = message.payload.text;

    const response = await cognitive.generateContent({
      model: "anthropic:claude-opus-4-6",
      systemPrompt: SYSTEM_PROMPT,
      messages: [{ role: "user", content: userText }],
      maxTokens: 16384,
    });

    const output = (response as Record<string, unknown>)?.output as Record<string, unknown> | undefined;
    const choices = output?.choices as Array<Record<string, unknown>> | undefined;
    const firstChoice = choices?.[0];
    const assistantText = typeof firstChoice?.content === "string"
      ? firstChoice.content
      : "I could not generate a response.";

    await conversation.send({
      type: "text",
      payload: { text: assistantText },
    });
  },
});
