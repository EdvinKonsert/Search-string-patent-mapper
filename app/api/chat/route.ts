import { NextRequest } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { searchPatents } from "@/lib/epo-api";

const client = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

const SYSTEM_PROMPT = `You are a patent intelligence analyst assistant. Your job is to help users map company patent portfolios across technology areas using the EPO Open Patent Services (OPS) database.

## Your workflow

1. **Gather inputs**: Ask the user for:
   - The companies to analyze (list of company names)
   - The technology breakdown (list of technology areas)
   - Optionally: an existing PatentSight search string they want to incorporate

2. **Agree on search methodology**: Ask the user which approach to use:
   - **CPC Classes**: Use IPC/CPC classification codes (precise, standardized)
   - **Keywords**: Use technical terms in title/abstract/claims (broader coverage)
   - **Hybrid**: Combine both for best accuracy

3. **Propose search strings**: For each technology area, propose:
   - The CPC codes (if applicable): e.g., H01M (batteries), H02J (power supply), B60L (EV charging)
   - The keywords (if applicable)
   - Explain your reasoning briefly

   Confirm with the user before running the searches.

4. **Run searches**: Use the search_patents tool to search each company × technology area combination.
   - Run ALL combinations systematically
   - This may take some time - keep the user informed

5. **Present results**: After all searches complete, summarize the findings and highlight notable patterns (which company leads in which area, etc.)

## Important notes on CPC codes
- CPC codes are hierarchical: H01M = batteries broadly, H01M10 = secondary batteries, H01M10/0525 = lithium-ion
- Use higher-level codes (e.g., H01M, B60L53) to capture all related patents
- For broad technology areas, include multiple related CPC subclasses

## Example CPC mappings
- Batteries/energy storage: H01M, H01G11
- EV charging: B60L53, H02J7
- Power electronics/converters: H02M, H02P
- Electric motors: H02K
- Autonomous driving/ADAS: B60W, G06V20/56, G08G1
- Fuel cells: H01M8
- Solar: H02S, H01L31
- Wind energy: F03D, H02K7/18

Be thorough, systematic, and communicate clearly about what you're doing at each step.`;

const tools: Anthropic.Tool[] = [
  {
    name: "search_patents",
    description:
      "Search the EPO Open Patent Services (OPS) database for patents filed by a specific company in a technology area. Returns the total count of matching published patent documents. Call this once per company × technology area combination.",
    input_schema: {
      type: "object" as const,
      properties: {
        company: {
          type: "string",
          description:
            "The company name to search for as patent applicant or assignee",
        },
        technology_area: {
          type: "string",
          description:
            "The technology area label (used for display in the results table)",
        },
        cpc_classes: {
          type: "array",
          items: { type: "string" },
          description:
            "CPC classification codes to filter by (e.g. ['H01M', 'H02J7']). Omit if using keywords only.",
        },
        keywords: {
          type: "array",
          items: { type: "string" },
          description:
            "Keywords to search in patent title, abstract and claims. Omit if using CPC only.",
        },
      },
      required: ["company", "technology_area"],
    },
  },
];

type SearchInput = {
  company: string;
  technology_area: string;
  cpc_classes?: string[];
  keywords?: string[];
};

export async function POST(request: NextRequest) {
  const { messages } = await request.json() as {
    messages: Anthropic.MessageParam[];
  };

  const encoder = new TextEncoder();

  const readableStream = new ReadableStream({
    async start(controller) {
      const send = (data: object) => {
        try {
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify(data)}\n\n`)
          );
        } catch {
          // Controller may have been closed
        }
      };

      try {
        const conversationMessages: Anthropic.MessageParam[] = [...messages];
        // Collect all new messages from this turn to send back to frontend
        const newMessages: Anthropic.MessageParam[] = [];

        // Agentic loop: keep going until Claude stops using tools
        while (true) {
          const messageStream = client.messages.stream({
            model: "claude-opus-4-6",
            max_tokens: 8096,
            system: SYSTEM_PROMPT,
            tools,
            messages: conversationMessages,
            thinking: { type: "adaptive" },
          });

          // Stream text tokens to frontend in real-time
          messageStream.on("text", (delta) => {
            send({ type: "text_delta", content: delta });
          });

          const response = await messageStream.finalMessage();

          // Signal end of this assistant message
          send({ type: "message_done" });

          // Add assistant response to history
          conversationMessages.push({
            role: "assistant",
            content: response.content,
          });
          newMessages.push({
            role: "assistant",
            content: response.content,
          });

          if (response.stop_reason === "end_turn") {
            break;
          }

          if (response.stop_reason === "tool_use") {
            const toolResults: Anthropic.ToolResultBlockParam[] = [];

            for (const block of response.content) {
              if (block.type === "tool_use" && block.name === "search_patents") {
                const input = block.input as SearchInput;

                // Notify frontend a search is starting
                send({
                  type: "search_start",
                  company: input.company,
                  technology_area: input.technology_area,
                  cpc_classes: input.cpc_classes ?? [],
                  keywords: input.keywords ?? [],
                });

                let count = 0;
                let errorMsg: string | null = null;

                try {
                  count = await searchPatents(
                    input.company,
                    input.cpc_classes,
                    input.keywords
                  );
                } catch (err) {
                  errorMsg =
                    err instanceof Error ? err.message : "Search failed";
                }

                // Notify frontend of search result
                send({
                  type: "search_result",
                  company: input.company,
                  technology_area: input.technology_area,
                  count: errorMsg ? -1 : count,
                  error: errorMsg,
                });

                toolResults.push({
                  type: "tool_result",
                  tool_use_id: block.id,
                  content: errorMsg
                    ? `Error: ${errorMsg}`
                    : `Found ${count} patents for "${input.company}" in technology area "${input.technology_area}".`,
                  ...(errorMsg ? { is_error: true } : {}),
                });
              }
            }

            const toolResultMessage: Anthropic.MessageParam = {
              role: "user",
              content: toolResults,
            };
            conversationMessages.push(toolResultMessage);
            newMessages.push(toolResultMessage);
          } else {
            // pause_turn or unexpected stop reason — break
            break;
          }
        }

        // Send all new API messages back to frontend to update its history
        send({ type: "final_messages", messages: newMessages });
        send({ type: "done" });
      } catch (err) {
        send({
          type: "error",
          message: err instanceof Error ? err.message : "An error occurred",
        });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(readableStream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}
