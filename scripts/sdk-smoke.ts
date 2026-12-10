// Empirical check of Agent SDK behaviors this project depends on.
import { query, tool, createSdkMcpServer, type SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";

const roll = tool("roll", "Roll dice. Returns the total.", { expr: z.string() }, async ({ expr }) => {
  const m = /^(\d+)d(\d+)$/.exec(expr.trim());
  if (!m) return { content: [{ type: "text", text: `bad expr ${expr}` }], isError: true };
  let t = 0; for (let i = 0; i < +m[1]; i++) t += 1 + Math.floor(Math.random() * +m[2]);
  return { content: [{ type: "text", text: `${expr} = ${t}` }] };
}, { alwaysLoad: true });
const server = createSdkMcpServer({ name: "dnd", version: "0.0.1", tools: [roll] });

const waiters: Array<() => void> = [];
const turnDone = () => new Promise<void>((r) => waiters.push(r));
async function* input(): AsyncGenerator<SDKUserMessage> {
  const msgs = [
    "Spawn the 'steve' agent (wait for it, do not run it in the background) and ask it: what is your name and roll 2d6 using your roll tool. Report its exact reply.",
    "Now send a follow-up message to that same steve agent asking: what did you roll a moment ago? Report its exact reply.",
  ];
  for (const text of msgs) {
    yield { type: "user", message: { role: "user", content: text }, parent_tool_use_id: null };
    await turnDone();
  }
}

const q = query({
  prompt: input(),
  options: {
    systemPrompt: { type: "custom", prompt: "You are a terse coordinator. Use the Agent tool to delegate. Use SendMessage to continue an existing agent." },
    model: "sonnet",
    permissionMode: "bypassPermissions",
    allowDangerouslySkipPermissions: true,
    settingSources: [],
    mcpServers: { dnd: server },
    allowedTools: ["Agent", "SendMessage", "ListAgents", "mcp__dnd__roll"],
    tools: ["Agent", "SendMessage", "ListAgents"],
    forwardSubagentText: true,
    maxTurns: 20,
    agents: {
      steve: {
        description: "Steve, a player character.",
        prompt: "You are playing Steve the halfling rogue. Always answer in character, briefly. You have a roll tool; use it when asked to roll.",
        tools: ["mcp__dnd__roll"],
        model: "haiku",
        omitClaudeMd: true,
      },
    },
  },
});
for await (const m of q) {
  if (m.type === "system" && m.subtype === "init") {
    console.log("INIT apiKeySource=", (m as any).apiKeySource, "model=", m.model, "mcp=", JSON.stringify(m.mcp_servers), "agents=", (m as any).agents, "tools=", m.tools.filter((t: string) => /Agent|Task|Send|mcp/.test(t)));
  } else if (m.type === "assistant") {
    for (const b of m.message.content as any[]) {
      if (b.type === "text") console.log(`[assistant${m.parent_tool_use_id ? " sub:" + ((m as any).agent_id ?? m.parent_tool_use_id) : ""}]`, b.text.slice(0, 300));
      if (b.type === "tool_use") console.log(`[tool_use${m.parent_tool_use_id ? " sub" : ""}] ${b.name}`, JSON.stringify(b.input).slice(0, 200));
    }
  } else if (m.type === "user" && m.parent_tool_use_id === null && (m as any).tool_use_result) {
    console.log("[tool_result]", JSON.stringify((m as any).tool_use_result).slice(0, 300));
  } else if (m.type === "result") {
    console.log("RESULT", m.subtype, "cost=", m.total_cost_usd, "turns=", m.num_turns, (m as any).errors ?? "");
    waiters.shift()?.();
  }
}
