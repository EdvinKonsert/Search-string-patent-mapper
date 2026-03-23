"use client";

import { useRef, useState, useEffect, useCallback } from "react";
import type Anthropic from "@anthropic-ai/sdk";

// ─── Types ───────────────────────────────────────────────────────────────────

type DisplayMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
};

type PatentResult = {
  company: string;
  technology_area: string;
  count: number;
  error?: string | null;
};

type SearchProgress = {
  company: string;
  technology_area: string;
  cpc_classes: string[];
  keywords: string[];
  status: "searching" | "done" | "error";
  count?: number;
  error?: string | null;
};

type SSEEvent =
  | { type: "text_delta"; content: string }
  | { type: "message_done" }
  | { type: "search_start"; company: string; technology_area: string; cpc_classes: string[]; keywords: string[] }
  | { type: "search_result"; company: string; technology_area: string; count: number; error: string | null }
  | { type: "final_messages"; messages: Anthropic.MessageParam[] }
  | { type: "done" }
  | { type: "error"; message: string };

// ─── Utility: format text with basic markdown ────────────────────────────────

function formatMessage(text: string): string {
  return text
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.+?)\*/g, "<em>$1</em>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/^### (.+)$/gm, "<h3>$1</h3>")
    .replace(/^## (.+)$/gm, "<h2>$1</h2>")
    .replace(/^# (.+)$/gm, "<h1>$1</h1>")
    .replace(/^[-•] (.+)$/gm, "<li>$1</li>")
    .replace(/(<li>.*<\/li>\n?)+/gs, "<ul>$&</ul>")
    .replace(/\n/g, "<br/>");
}

// ─── Results table component ─────────────────────────────────────────────────

function PatentResultsTable({ results }: { results: PatentResult[] }) {
  if (results.length === 0) return null;

  const companies = [...new Set(results.map((r) => r.company))];
  const techAreas = [...new Set(results.map((r) => r.technology_area))];

  const getCount = (company: string, techArea: string) => {
    const r = results.find(
      (x) => x.company === company && x.technology_area === techArea
    );
    if (!r) return null;
    if (r.error) return { value: -1, error: r.error };
    return { value: r.count, error: null };
  };

  const maxCount = Math.max(...results.filter((r) => !r.error).map((r) => r.count));

  const getCellColor = (count: number | null) => {
    if (count === null || count < 0) return "bg-slate-50 text-slate-400";
    if (count === 0) return "bg-white text-slate-400";
    const intensity = Math.min(count / maxCount, 1);
    if (intensity < 0.2) return "bg-blue-50 text-blue-700";
    if (intensity < 0.4) return "bg-blue-100 text-blue-800";
    if (intensity < 0.6) return "bg-blue-200 text-blue-900";
    if (intensity < 0.8) return "bg-blue-300 text-blue-900";
    return "bg-blue-500 text-white";
  };

  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 shadow-sm">
      <table className="min-w-full text-sm">
        <thead>
          <tr className="bg-slate-800 text-white">
            <th className="px-4 py-2.5 text-left font-semibold rounded-tl-lg sticky left-0 bg-slate-800 z-10">
              Company
            </th>
            {techAreas.map((area, i) => (
              <th
                key={area}
                className={`px-4 py-2.5 text-center font-semibold min-w-[130px] ${
                  i === techAreas.length - 1 ? "rounded-tr-lg" : ""
                }`}
              >
                {area}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {companies.map((company, ci) => (
            <tr
              key={company}
              className={ci % 2 === 0 ? "bg-white" : "bg-slate-50"}
            >
              <td className="px-4 py-2.5 font-medium sticky left-0 bg-inherit border-r border-slate-100 z-10">
                {company}
              </td>
              {techAreas.map((area) => {
                const cell = getCount(company, area);
                const colorClass = getCellColor(cell?.value ?? null);
                return (
                  <td
                    key={area}
                    className={`px-4 py-2.5 text-center tabular-nums font-medium transition-colors ${colorClass}`}
                    title={cell?.error ?? undefined}
                  >
                    {cell === null ? (
                      <span className="text-slate-300">—</span>
                    ) : cell.error ? (
                      <span title={cell.error} className="cursor-help">⚠</span>
                    ) : (
                      cell.value.toLocaleString()
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ─── Search progress component ────────────────────────────────────────────────

function SearchProgressPanel({ searches }: { searches: SearchProgress[] }) {
  if (searches.length === 0) return null;

  const done = searches.filter((s) => s.status !== "searching").length;
  const total = searches.length;

  return (
    <div className="border border-blue-100 bg-blue-50 rounded-lg p-3 text-xs">
      <div className="flex items-center justify-between mb-2">
        <span className="font-semibold text-blue-800">
          🔍 Running patent searches ({done}/{total})
        </span>
        {done < total && (
          <span className="animate-pulse text-blue-600">●</span>
        )}
      </div>
      <div className="space-y-1 max-h-48 overflow-y-auto">
        {searches.map((s, i) => (
          <div key={i} className="flex items-center gap-2">
            <span className="w-4 text-center">
              {s.status === "searching" ? (
                <span className="animate-spin inline-block">⟳</span>
              ) : s.status === "done" ? (
                "✓"
              ) : (
                "✗"
              )}
            </span>
            <span
              className={`flex-1 ${
                s.status === "error"
                  ? "text-red-600"
                  : s.status === "done"
                  ? "text-green-700"
                  : "text-blue-700"
              }`}
            >
              {s.company} × {s.technology_area}
            </span>
            {s.status === "done" && s.count !== undefined && (
              <span className="font-mono text-slate-600">
                {s.count.toLocaleString()}
              </span>
            )}
            {s.status === "error" && (
              <span className="text-red-500 text-xs truncate max-w-[120px]" title={s.error ?? ""}>
                {s.error}
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Main page ────────────────────────────────────────────────────────────────

export default function Home() {
  const [displayMessages, setDisplayMessages] = useState<DisplayMessage[]>([]);
  const [apiMessages, setApiMessages] = useState<Anthropic.MessageParam[]>([]);
  const [patentResults, setPatentResults] = useState<PatentResult[]>([]);
  const [searchProgress, setSearchProgress] = useState<SearchProgress[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [input, setInput] = useState("");
  const [streamingText, setStreamingText] = useState("");
  const [error, setError] = useState<string | null>(null);

  const streamingTextRef = useRef("");
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Auto-scroll to bottom
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [displayMessages, streamingText, searchProgress]);

  const handleSubmit = useCallback(
    async (text: string) => {
      if (!text.trim() || isLoading) return;

      setError(null);
      setInput("");
      setStreamingText("");
      streamingTextRef.current = "";

      const userMsg: DisplayMessage = {
        id: crypto.randomUUID(),
        role: "user",
        content: text.trim(),
      };

      setDisplayMessages((prev) => [...prev, userMsg]);

      const newApiMessages: Anthropic.MessageParam[] = [
        ...apiMessages,
        { role: "user", content: text.trim() },
      ];
      setApiMessages(newApiMessages);
      setIsLoading(true);
      setSearchProgress([]);

      try {
        const response = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ messages: newApiMessages }),
        });

        if (!response.ok) {
          throw new Error(`HTTP ${response.status}: ${await response.text()}`);
        }

        const reader = response.body!.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const parts = buffer.split("\n\n");
          buffer = parts.pop() ?? "";

          for (const part of parts) {
            if (!part.startsWith("data: ")) continue;
            const raw = part.slice(6).trim();
            if (!raw) continue;

            let event: SSEEvent;
            try {
              event = JSON.parse(raw);
            } catch {
              continue;
            }

            switch (event.type) {
              case "text_delta": {
                streamingTextRef.current += event.content;
                setStreamingText(streamingTextRef.current);
                break;
              }

              case "message_done": {
                const text = streamingTextRef.current;
                if (text) {
                  setDisplayMessages((prev) => [
                    ...prev,
                    {
                      id: crypto.randomUUID(),
                      role: "assistant",
                      content: text,
                    },
                  ]);
                }
                streamingTextRef.current = "";
                setStreamingText("");
                break;
              }

              case "search_start": {
                setSearchProgress((prev) => [
                  ...prev,
                  {
                    company: event.company,
                    technology_area: event.technology_area,
                    cpc_classes: event.cpc_classes,
                    keywords: event.keywords,
                    status: "searching",
                  },
                ]);
                break;
              }

              case "search_result": {
                setSearchProgress((prev) =>
                  prev.map((s) =>
                    s.company === event.company &&
                    s.technology_area === event.technology_area
                      ? {
                          ...s,
                          status: event.error ? "error" : "done",
                          count: event.count,
                          error: event.error,
                        }
                      : s
                  )
                );
                if (!event.error) {
                  setPatentResults((prev) => [
                    ...prev,
                    {
                      company: event.company,
                      technology_area: event.technology_area,
                      count: event.count,
                    },
                  ]);
                }
                break;
              }

              case "final_messages": {
                setApiMessages((prev) => [...prev, ...event.messages]);
                break;
              }

              case "done": {
                setIsLoading(false);
                break;
              }

              case "error": {
                setError(event.message);
                setIsLoading(false);
                break;
              }
            }
          }
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "An error occurred");
        setIsLoading(false);
      }
    },
    [apiMessages, isLoading]
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmit(input);
    }
  };

  const resetSession = () => {
    setDisplayMessages([]);
    setApiMessages([]);
    setPatentResults([]);
    setSearchProgress([]);
    setStreamingText("");
    streamingTextRef.current = "";
    setError(null);
    setIsLoading(false);
    inputRef.current?.focus();
  };

  const hasResults = patentResults.length > 0;

  return (
    <div className="flex flex-col h-screen max-h-screen">
      {/* Header */}
      <header className="bg-white border-b border-slate-200 px-4 py-3 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 bg-blue-600 rounded-lg flex items-center justify-center text-white text-sm font-bold">
            P
          </div>
          <div>
            <h1 className="font-semibold text-slate-900 text-sm leading-tight">
              Patent Search Mapper
            </h1>
            <p className="text-xs text-slate-500 leading-tight">
              Powered by Claude + Lens.org
            </p>
          </div>
        </div>
        <button
          onClick={resetSession}
          className="text-xs text-slate-500 hover:text-slate-700 px-2 py-1 rounded hover:bg-slate-100 transition-colors"
        >
          New session
        </button>
      </header>

      {/* Main content: chat + optional results panel */}
      <div className={`flex flex-1 min-h-0 ${hasResults ? "gap-0" : ""}`}>
        {/* Chat panel */}
        <div
          className={`flex flex-col min-h-0 ${
            hasResults ? "w-[55%] border-r border-slate-200" : "w-full"
          }`}
        >
          {/* Messages */}
          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
            {displayMessages.length === 0 && !isLoading && (
              <div className="flex flex-col items-center justify-center h-full text-center py-16">
                <div className="w-14 h-14 bg-blue-50 rounded-2xl flex items-center justify-center mb-4 text-2xl">
                  🔬
                </div>
                <h2 className="font-semibold text-slate-700 mb-2">
                  Patent Portfolio Analyzer
                </h2>
                <p className="text-sm text-slate-500 max-w-sm mb-6">
                  Tell me which companies and technology areas you want to
                  analyze. I&apos;ll help you build search strings and map
                  patent counts across your matrix.
                </p>
                <div className="grid grid-cols-1 gap-2 w-full max-w-sm">
                  {[
                    "Analyze Tesla, BYD, VW across: Battery management, EV charging, Power electronics",
                    "Compare Apple, Samsung, Qualcomm in: 5G, AI chips, Display technology",
                    "Map Siemens, ABB, Schneider in: Industrial automation, Energy storage, Grid management",
                  ].map((suggestion) => (
                    <button
                      key={suggestion}
                      onClick={() => handleSubmit(suggestion)}
                      className="text-left text-xs bg-white border border-slate-200 rounded-lg px-3 py-2 hover:border-blue-300 hover:bg-blue-50 transition-colors text-slate-600"
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {displayMessages.map((msg) => (
              <div
                key={msg.id}
                className={`flex ${
                  msg.role === "user" ? "justify-end" : "justify-start"
                }`}
              >
                {msg.role === "assistant" && (
                  <div className="w-6 h-6 rounded-full bg-blue-600 flex items-center justify-center text-white text-xs font-bold shrink-0 mt-0.5 mr-2">
                    A
                  </div>
                )}
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                    msg.role === "user"
                      ? "bg-blue-600 text-white rounded-tr-sm"
                      : "bg-white border border-slate-200 text-slate-800 rounded-tl-sm shadow-sm"
                  }`}
                >
                  {msg.role === "user" ? (
                    <span className="whitespace-pre-wrap">{msg.content}</span>
                  ) : (
                    <div
                      className="message-content"
                      dangerouslySetInnerHTML={{
                        __html: formatMessage(msg.content),
                      }}
                    />
                  )}
                </div>
              </div>
            ))}

            {/* Search progress (shown inline in chat) */}
            {searchProgress.length > 0 && (
              <div className="flex justify-start">
                <div className="w-6 h-6 rounded-full bg-blue-600 flex items-center justify-center text-white text-xs font-bold shrink-0 mt-0.5 mr-2">
                  A
                </div>
                <div className="max-w-[85%] w-full">
                  <SearchProgressPanel searches={searchProgress} />
                </div>
              </div>
            )}

            {/* Streaming text */}
            {streamingText && (
              <div className="flex justify-start">
                <div className="w-6 h-6 rounded-full bg-blue-600 flex items-center justify-center text-white text-xs font-bold shrink-0 mt-0.5 mr-2">
                  A
                </div>
                <div className="max-w-[85%] bg-white border border-slate-200 rounded-2xl rounded-tl-sm px-4 py-2.5 text-sm leading-relaxed text-slate-800 shadow-sm">
                  <div
                    className="message-content"
                    dangerouslySetInnerHTML={{
                      __html: formatMessage(streamingText),
                    }}
                  />
                  <span className="animate-pulse">▊</span>
                </div>
              </div>
            )}

            {/* Typing indicator (no text yet) */}
            {isLoading && !streamingText && searchProgress.length === 0 && (
              <div className="flex justify-start">
                <div className="w-6 h-6 rounded-full bg-blue-600 flex items-center justify-center text-white text-xs font-bold shrink-0 mt-0.5 mr-2">
                  A
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl rounded-tl-sm px-4 py-3 shadow-sm">
                  <div className="flex gap-1">
                    {[0, 1, 2].map((i) => (
                      <div
                        key={i}
                        className="w-1.5 h-1.5 bg-slate-400 rounded-full animate-bounce"
                        style={{ animationDelay: `${i * 150}ms` }}
                      />
                    ))}
                  </div>
                </div>
              </div>
            )}

            {error && (
              <div className="bg-red-50 border border-red-200 rounded-lg px-4 py-3 text-sm text-red-700">
                <strong>Error:</strong> {error}
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Input area */}
          <div className="px-4 py-3 bg-white border-t border-slate-200 shrink-0">
            <div className="flex gap-2 items-end">
              <textarea
                ref={inputRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Describe companies and technology areas to analyze..."
                disabled={isLoading}
                rows={1}
                className="flex-1 resize-none rounded-xl border border-slate-300 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent disabled:opacity-50 disabled:cursor-not-allowed leading-relaxed max-h-32 overflow-y-auto"
                style={{
                  height: "auto",
                  minHeight: "42px",
                }}
                onInput={(e) => {
                  const target = e.target as HTMLTextAreaElement;
                  target.style.height = "auto";
                  target.style.height = `${Math.min(target.scrollHeight, 128)}px`;
                }}
              />
              <button
                onClick={() => handleSubmit(input)}
                disabled={isLoading || !input.trim()}
                className="shrink-0 w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                {isLoading ? (
                  <svg className="animate-spin w-4 h-4" viewBox="0 0 24 24">
                    <circle
                      className="opacity-25"
                      cx="12" cy="12" r="10"
                      stroke="currentColor" strokeWidth="4" fill="none"
                    />
                    <path
                      className="opacity-75"
                      fill="currentColor"
                      d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
                    />
                  </svg>
                ) : (
                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z" strokeLinecap="round" strokeLinejoin="round"/>
                  </svg>
                )}
              </button>
            </div>
            <p className="text-xs text-slate-400 mt-1.5 px-1">
              Enter to send · Shift+Enter for new line
            </p>
          </div>
        </div>

        {/* Results panel */}
        {hasResults && (
          <div className="w-[45%] flex flex-col min-h-0 bg-slate-50">
            <div className="px-4 py-3 bg-white border-b border-slate-200 flex items-center justify-between shrink-0">
              <div>
                <h2 className="font-semibold text-sm text-slate-800">
                  Patent Results
                </h2>
                <p className="text-xs text-slate-500">
                  {[...new Set(patentResults.map((r) => r.company))].length} companies ×{" "}
                  {[...new Set(patentResults.map((r) => r.technology_area))].length} technology areas
                </p>
              </div>
              <button
                onClick={() => setPatentResults([])}
                className="text-xs text-slate-400 hover:text-slate-600 px-2 py-1 rounded hover:bg-slate-100 transition-colors"
              >
                Clear
              </button>
            </div>

            <div className="flex-1 overflow-auto p-4">
              <PatentResultsTable results={patentResults} />

              {/* Legend */}
              <div className="mt-4 flex items-center gap-3 text-xs text-slate-500">
                <span>Intensity:</span>
                <div className="flex gap-1 items-center">
                  {[
                    "bg-white border border-slate-200",
                    "bg-blue-50",
                    "bg-blue-100",
                    "bg-blue-200",
                    "bg-blue-300",
                    "bg-blue-500",
                  ].map((cls, i) => (
                    <div key={i} className={`w-4 h-4 rounded ${cls}`} />
                  ))}
                </div>
                <span>Low → High</span>
              </div>

              {/* Search details */}
              {searchProgress.length > 0 && (
                <div className="mt-4">
                  <h3 className="text-xs font-semibold text-slate-600 mb-2">
                    Search details
                  </h3>
                  <div className="space-y-1.5">
                    {[
                      ...new Set(
                        searchProgress.map((s) => s.technology_area)
                      ),
                    ].map((area) => {
                      const s = searchProgress.find(
                        (x) => x.technology_area === area
                      );
                      if (!s) return null;
                      return (
                        <div key={area} className="text-xs bg-white rounded border border-slate-100 px-3 py-2">
                          <div className="font-medium text-slate-700">
                            {area}
                          </div>
                          {s.cpc_classes.length > 0 && (
                            <div className="text-slate-500 mt-0.5">
                              CPC:{" "}
                              <span className="font-mono">
                                {s.cpc_classes.join(", ")}
                              </span>
                            </div>
                          )}
                          {s.keywords.length > 0 && (
                            <div className="text-slate-500 mt-0.5">
                              Keywords: {s.keywords.join(", ")}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
