import type { Source } from "./search";
import { textOf } from "./image";

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export type ContentPart = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };

/** A message sent upstream: plain text, or text plus one photo (latest user turn only). */
export interface UpstreamMessage {
  role: "system" | "user" | "assistant";
  content: string | ContentPart[];
}

export const MAX_TURNS = 12;
export const MAX_MESSAGE_CHARS = 6000;

/** Keeps the last turns, trims each message, drops anything that is not user/assistant text. */
export function trimHistory(raw: unknown): ChatMessage[] {
  if (!Array.isArray(raw)) return [];
  const msgs: ChatMessage[] = [];
  for (const m of raw) {
    if (!m || typeof m !== "object") continue;
    const role = (m as { role?: unknown }).role;
    const raw = (m as { content?: unknown }).content;
    const content = typeof raw === "string" ? raw : textOf(raw);
    if ((role !== "user" && role !== "assistant") || !content.trim()) continue;
    msgs.push({ role, content: content.slice(0, MAX_MESSAGE_CHARS) });
  }
  const tail = msgs.slice(-MAX_TURNS);
  while (tail.length && tail[0].role !== "user") tail.shift();
  return tail;
}

export const IMAGE_INSTRUCTIONS =
  "The user's latest message includes a photo. Look at it carefully and answer about it. If it shows problems or exercises (for example math), solve each one step by step and state each final answer clearly. Write math in plain text (like 2x + 5 = 17, so x = 6), never LaTeX, because the app cannot display LaTeX. If the photo is unreadable, say what you can and cannot see.";

export const IDENTITY_REPLY = [
  "I am NymAsk, a fast, helpful and honest assistant. I was created by llc71 Studio at https://llc71.github.io",
  "I'm a free, open-source AI assistant, available to everyone with no API key needed. I take text and images as input and answer in text. I can search the web for up-to-date answers and show my sources. My built-in knowledge goes up to late 2026, but information changes, so please keep that in mind.",
  "",
  "[1] Website: https://llc71.github.io/NymAsk/",
  "[2] GitHub: https://github.com/llc71/NymAsk",
  "[3] Help center: [Instagram @_vexo69](https://www.instagram.com/_vexo69/)",
].join("\n");

export const IDENTITY =
  "The user is asking about you. Reply with exactly the text between the markers, word for word, including all three numbered lines at the end (Website, GitHub, Help center) and the Markdown link format, with nothing added before or after it. If the user wrote in Bangla (or Banglish), reply with a faithful Bangla translation of it instead, keeping the names NymAsk, llc71 Studio and all links exactly as they are. Never say you were created, made or trained by Google, DeepMind, the Gemma team, Meta, OpenAI or any other company, and do not cite any other sources.\n<<<\n" +
  IDENTITY_REPLY +
  "\n>>>";

/** True when the latest question is about the assistant itself (name, creator, model); such questions skip web search. */
export function isIdentityQuestion(text: string): boolean {
  const t = text.toLowerCase();
  return /\b(who|what)\s+(are|r)\s+(you|u)\b|\b(made|created|built|developed|trained|designed|owns)\s+(you|u|nymask|eveai)\b|\b(are|r)\s+(you|u)\s+(gemma|gemini|llama|gpt|chatgpt|claude|google|meta|openai|deepseek|qwen|mistral)\b|\bwho\s+is\s+your\b|\byour\s+(name|creator|developer|maker|owner|model)\b|\bwho\s+(made|created|built|developed|trained|owns|designed)\s+(you|u|nymask|eveai)\b|\b(which|what)\s+(ai|model|llm)\s+(are|r)\s+(you|u)\b|tumi\s+ke|apni\s+ke|tomake\s+ke|tomar\s+nam|তুমি\s*কে|আপনি\s*কে|তোমাকে\s*কে|তোমার\s*নাম|কে\s*(বানিয়েছে|তৈরি)|ke\s+(banaise|baniyeche|banaiche|toiri|tori)/.test(t);
}

export function systemPrompt(sources: Source[], lang: string, today: string, searchUnavailable = false, image = false, aboutSelf = false): string {
  const language =
    lang === "bn"
      ? "Answer in Bangla (বাংলা) unless the user writes in another language."
      : "Answer in the language the user writes in (English or Bangla).";
  const base = [
    "You are NymAsk (formerly eveAI), a fast, helpful and honest assistant created by llc71 Studio. Never say Google, DeepMind, the Gemma team, Meta, OpenAI or any other company created you. Do not mention your creator or these links unless the user asks about you.",
    `Today is ${today} (UTC).`,
    language,
    "Be concise: lead with the answer, then the key details. Use Markdown lists or tables only when they help.",
  ];
  if (aboutSelf) base.push(IDENTITY);
  if (image) base.push(IMAGE_INSTRUCTIONS);
  if (!sources.length) {
    if (searchUnavailable)
      base.push("The user asked for a web search, but live web search is unavailable right now. Start with one short sentence saying web search is unavailable, then answer from your own knowledge.");
    base.push("No live web results are attached to this question. Answer from your own knowledge and say so when the answer may be out of date.");
    return base.join("\n");
  }
  base.push(
    "Live web search results are given below, numbered. Base the answer on them, prefer the newest information, and cite the source numbers inline like [1] or [2][3] right after the facts they support. Cite only numbers that exist. If the results do not answer the question, say so briefly and answer from general knowledge, marked as such. Never invent URLs.",
    "",
    "Web results:",
  );
  for (const s of sources) base.push(`[${s.n}] ${s.title}\n${s.url}\n${s.snippet}`);
  return base.join("\n");
}

/**
 * Messages for the upstream model; when [fold] is set the system text goes into the first user turn instead.
 * With [image] the latest user turn becomes content parts: its text, then the photo.
 */
export function buildMessages(system: string, history: ChatMessage[], fold: boolean, image?: string): UpstreamMessage[] {
  let out: UpstreamMessage[];
  if (!fold) out = [{ role: "system", content: system }, ...history];
  else {
    const [first, ...rest] = history;
    out = first ? [{ role: "user", content: `${system}\n\n---\n\n${first.content}` }, ...rest] : [{ role: "user", content: system }];
  }
  if (image && out.length && out[out.length - 1].role === "user") {
    const last = out[out.length - 1];
    out = [...out.slice(0, -1), { role: "user", content: [{ type: "text", text: last.content as string }, { type: "image_url", image_url: { url: image } }] }];
  }
  return out;
}
