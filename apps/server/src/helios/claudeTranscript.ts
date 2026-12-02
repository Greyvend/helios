// A Claude Code session as Helios shows it: every message and tool call on its live branch,
// across compactions and across the transcript files a continued session spans.
import {
  MessageId,
  TurnItemId,
  type OrchestrationV2ConversationMessage,
  type OrchestrationV2TurnItem,
  type ThreadId,
} from "@t3tools/contracts";
import { dynamicToolTitle, formatReadToolLabel } from "@t3tools/shared/toolActivity";
import * as DateTime from "effect/DateTime";

import { field, text } from "../orchestration-v2/unknownField.ts";
import { claudeUserText } from "../project/AgentSessionScanner.ts";

export type TranscriptRecord = Readonly<Record<string, unknown>>;

const MAX_MESSAGE_CHARS = 200_000;
const MAX_OUTPUT_CHARS = 20_000;
const ITEM_PREFIX = "helios-transcript:turn-item";
// The first imports' items. A thread keeps an item's first position, so syncs hide these and
// write the history afresh rather than rewriting them.
const FIRST_IMPORT_PREFIX = "thread-import:v1:turn-item";

const isRecord = (value: unknown): value is TranscriptRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const stringField = (record: unknown, key: string) => {
  const value = field(record, key);
  return typeof value === "string" ? value : undefined;
};

export function parseTranscript(contents: string): ReadonlyArray<TranscriptRecord> {
  const records: Array<TranscriptRecord> = [];
  for (const line of contents.split("\n")) {
    if (line.trim().length === 0) continue;
    try {
      const value: unknown = JSON.parse(line);
      if (isRecord(value)) records.push(value);
    } catch {
      // Claude may be halfway through writing the last line.
    }
  }
  return records;
}

/** Session ids of the transcript files this one names, such as the one a compaction continued from. */
export function namedTranscripts(contents: string): ReadonlySet<string> {
  return new Set(
    Array.from(
      contents.matchAll(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl/gi),
      (match) => match[1] ?? "",
    ),
  );
}

const contentBlocks = (record: TranscriptRecord): ReadonlyArray<unknown> => {
  const content = field(field(record, "message"), "content");
  return Array.isArray(content) ? content : [];
};

const isToolRecord = (record: TranscriptRecord) => {
  const blocks = contentBlocks(record);
  return (
    blocks.length > 0 &&
    blocks.every((block) => {
      const type = field(block, "type");
      return type === "tool_use" || type === "tool_result";
    })
  );
};

/**
 * The records of one file on the branch that ends at `tailUuid` (default: the file's last
 * record), oldest first. A rewound branch is left out; parallel tool calls hang off the branch
 * as siblings and stay in. `continuesFrom` names the record the history goes on from when that
 * record lives in another file.
 */
export function liveSegment(
  records: ReadonlyArray<TranscriptRecord>,
  tailUuid?: string,
): { readonly records: ReadonlyArray<TranscriptRecord>; readonly continuesFrom: string | null } {
  const main = records.filter(
    (record) => field(record, "isSidechain") !== true && stringField(record, "uuid") !== undefined,
  );
  const byUuid = new Map(main.map((record) => [stringField(record, "uuid") ?? "", record]));
  const live = new Set<string>();
  let continuesFrom: string | null = null;
  let next = tailUuid ?? stringField(main.at(-1), "uuid");
  while (next !== undefined && !live.has(next)) {
    const record = byUuid.get(next);
    if (record === undefined) {
      continuesFrom = next;
      break;
    }
    live.add(next);
    const logical = stringField(record, "logicalParentUuid");
    if (field(record, "subtype") === "compact_boundary" && logical !== undefined) {
      // A continued session copies the records a compaction kept, so the parent may be a copy.
      if (live.has(logical) || !byUuid.has(logical)) {
        continuesFrom = logical;
        break;
      }
    }
    next = stringField(record, "parentUuid") ?? logical;
  }
  for (const record of main) {
    const uuid = stringField(record, "uuid") ?? "";
    const parent = stringField(record, "parentUuid");
    if (!live.has(uuid) && parent !== undefined && live.has(parent) && isToolRecord(record)) {
      live.add(uuid);
    }
  }
  return {
    records: main.filter((record) => live.has(stringField(record, "uuid") ?? "")),
    continuesFrom,
  };
}

export type HistoryEntry =
  | {
      readonly kind: "message";
      readonly key: string;
      readonly role: "user" | "assistant";
      readonly text: string;
      readonly at: string;
      readonly messageId: string | undefined;
    }
  | {
      readonly kind: "tool";
      readonly key: string;
      readonly name: string;
      readonly input: unknown;
      readonly output: string | undefined;
      readonly failed: boolean;
      readonly at: string;
      readonly doneAt: string | undefined;
    }
  | {
      readonly kind: "context";
      readonly key: string;
      readonly title: string;
      readonly text: string;
      readonly at: string;
    }
  | {
      readonly kind: "compaction";
      readonly key: string;
      readonly at: string;
      readonly before: number | undefined;
      readonly after: number | undefined;
    };

const blockText = (content: unknown): string => {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((block) =>
      field(block, "type") === "text"
        ? (stringField(block, "text") ?? "")
        : field(block, "type") === "image"
          ? "[image]"
          : "",
    )
    .filter((part) => part.length > 0)
    .join("\n");
};

const clip = (value: string, max: number) =>
  value.length <= max ? value : `${value.slice(0, max)}\n… (${value.length - max} more characters)`;

const tokenCount = (value: unknown) =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;

const SYSTEM_REMINDER = /<system-reminder>([\s\S]*?)<\/system-reminder>\s*/g;
// Claude Code's note to the model about a local command; nobody saw it.
const COMMAND_CAVEAT = /^<local-command-caveat>/;

/** Markup the harness wraps around what it injects, removed so the text reads as markdown. */
function unwrap(raw: string): string {
  const summary = /<summary>([\s\S]*?)<\/summary>/.exec(raw)?.[1];
  return (summary ?? raw)
    .split("<artifact-content-authored-by-others/>")[0]!
    .replace(/<\/?[a-z][\w-]*(?:\s[^<>]*)?\/?>/gi, "")
    .replace(/\\([<>`*_[\]\\])/g, "$1")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Who put a user turn into the transcript, as Claude records it. The harness stores what it
 * injects (task notifications, other sessions' messages, a started session's brief, compaction
 * summaries) as user turns too. Null for a turn the user typed; else the label of its row, or
 * "hidden" for one nobody saw.
 */
function injectedLabel(record: TranscriptRecord): string | null {
  if (
    field(record, "isCompactSummary") === true ||
    field(record, "isVisibleInTranscriptOnly") === true
  ) {
    return "hidden";
  }
  const origin = field(record, "origin");
  const kind = field(origin, "kind");
  const turnOrigin = field(record, "turnOrigin");
  if (kind === "peer") return `Message from ${text(field(origin, "name")) ?? "another session"}`;
  if (turnOrigin === "host_synthetic") return "Context from the session that started this one";
  if (turnOrigin === "scheduled" || field(origin, "subkind") === "scheduled-trigger") {
    return "Scheduled task";
  }
  if (kind === "task-notification" || turnOrigin === "task_notification") return "Task update";
  if (kind === "plugin") return "hidden";
  if (field(record, "isMeta") === true) return "System";
  if (
    (turnOrigin !== undefined && turnOrigin !== null && turnOrigin !== "human") ||
    (kind !== undefined && kind !== "human") ||
    field(record, "promptSource") === "system"
  ) {
    return "System";
  }
  return null;
}

/** What Helios shows for a session's records, oldest first. */
export function historyEntries(records: ReadonlyArray<TranscriptRecord>): Array<HistoryEntry> {
  const entries: Array<HistoryEntry> = [];
  const tools = new Map<string, number>();
  let lastAt = "1970-01-01T00:00:00.000Z";
  for (const record of records) {
    const at = stringField(record, "timestamp") ?? lastAt;
    lastAt = at;
    const type = field(record, "type");
    if (type === "system") {
      if (field(record, "subtype") !== "compact_boundary") continue;
      const metadata = field(record, "compactMetadata");
      entries.push({
        kind: "compaction",
        key: stringField(record, "uuid") ?? String(entries.length),
        at,
        before: tokenCount(field(metadata, "preTokens")),
        after: tokenCount(field(metadata, "postTokens")),
      });
      continue;
    }
    if (type !== "user" && type !== "assistant") continue;
    if (type === "assistant" && field(record, "isMeta") === true) continue;
    const message = field(record, "message");
    const content = field(message, "content");
    if (type === "user") {
      for (const block of contentBlocks(record)) {
        if (field(block, "type") !== "tool_result") continue;
        const index = tools.get(stringField(block, "tool_use_id") ?? "");
        const tool = index === undefined ? undefined : entries[index];
        if (tool?.kind !== "tool") continue;
        entries[index as number] = {
          ...tool,
          output: clip(blockText(field(block, "content")), MAX_OUTPUT_CHARS),
          failed: field(block, "is_error") === true,
          doneAt: at,
        };
      }
      const label = injectedLabel(record);
      if (label === "hidden") continue;
      const key = stringField(record, "uuid") ?? String(entries.length);
      let rows = 0;
      const row = (title: string, shown: string) => {
        const body = unwrap(shown);
        if (body.length > 0) {
          entries.push({
            kind: "context",
            key: `${key}:${rows++}`,
            title,
            text: clip(body, MAX_MESSAGE_CHARS),
            at,
          });
        }
      };
      const raw = blockText(content);
      if (COMMAND_CAVEAT.test(raw.trim())) continue;
      // The desktop app prefixes turns with status for the model.
      for (const [, inner] of raw.matchAll(SYSTEM_REMINDER)) row("Status", inner ?? "");
      const rest = raw.replaceAll(SYSTEM_REMINDER, "");
      if (label !== null) {
        row(
          label,
          text(field(field(record, "origin"), "body")) ??
            rest.replace(/^\s*Background \(from the session that started this one\):\s*/, ""),
        );
        continue;
      }
      const typed = claudeUserText(rest.trim()).text;
      // The divider stands for the command that compacted.
      if (typed.length === 0 || /^\/compact(?:\s|$)/.test(typed)) continue;
      entries.push({
        kind: "message",
        key,
        role: "user",
        text: clip(typed, MAX_MESSAGE_CHARS),
        at,
        messageId: undefined,
      });
      continue;
    }
    const messageId = stringField(message, "id");
    for (const block of contentBlocks(record)) {
      const blockType = field(block, "type");
      if (blockType === "text") {
        const said = stringField(block, "text")?.trim() ?? "";
        if (said.length === 0) continue;
        const previous = entries.at(-1);
        // Claude writes each block of one reply as its own record.
        if (
          previous?.kind === "message" &&
          previous.role === "assistant" &&
          messageId !== undefined &&
          previous.messageId === messageId
        ) {
          entries[entries.length - 1] = {
            ...previous,
            text: clip(`${previous.text}\n\n${said}`, MAX_MESSAGE_CHARS),
          };
        } else {
          entries.push({
            kind: "message",
            key: stringField(record, "uuid") ?? String(entries.length),
            role: "assistant",
            text: clip(said, MAX_MESSAGE_CHARS),
            at,
            messageId,
          });
        }
      } else if (blockType === "tool_use") {
        const key = stringField(block, "id") ?? `${stringField(record, "uuid")}:${entries.length}`;
        tools.set(key, entries.length);
        entries.push({
          kind: "tool",
          key,
          name: stringField(block, "name") ?? "Tool",
          input: field(block, "input") ?? {},
          output: undefined,
          failed: false,
          at,
          doneAt: undefined,
        });
      }
    }
  }
  return entries;
}

export interface HistoryItem {
  readonly item: OrchestrationV2TurnItem;
  readonly message: OrchestrationV2ConversationMessage | null;
}

const FILE_TOOLS = new Set(["edit", "multiedit", "write", "notebookedit"]);

/** The thread's turn items for `entries`, each keyed to a slot that later syncs rewrite. */
export function historyItems(
  threadId: ThreadId,
  entries: ReadonlyArray<HistoryEntry>,
): Array<HistoryItem> {
  return entries.map((entry, index) => {
    const at = DateTime.makeUnsafe(entry.at);
    const base = {
      threadId,
      runId: null,
      nodeId: null,
      providerThreadId: null,
      providerTurnId: null,
      nativeItemRef: null,
      parentItemId: null,
      ordinal: index + 1,
      status: "completed" as const,
      title: null,
      startedAt: at,
      completedAt: at,
      updatedAt: at,
    };
    if (entry.kind === "message") {
      const messageId = MessageId.make(`${threadId}:transcript:${entry.key}`);
      const id = TurnItemId.make(`${ITEM_PREFIX}:${threadId}:${entry.key}`);
      const message: OrchestrationV2ConversationMessage = {
        createdBy: entry.role === "user" ? "user" : "agent",
        creationSource: "server",
        id: messageId,
        threadId,
        runId: null,
        nodeId: null,
        role: entry.role,
        text: entry.text,
        attachments: [],
        streaming: false,
        createdAt: at,
        updatedAt: at,
      };
      const item: OrchestrationV2TurnItem =
        entry.role === "user"
          ? {
              ...base,
              id,
              createdBy: "user",
              creationSource: "server",
              type: "user_message",
              messageId,
              inputIntent: "turn_start",
              text: entry.text,
              attachments: [],
            }
          : {
              ...base,
              id,
              type: "assistant_message",
              messageId,
              text: entry.text,
              streaming: false,
            };
      return { item, message };
    }
    const id = TurnItemId.make(`${ITEM_PREFIX}:${threadId}:${entry.key}`);
    if (entry.kind === "compaction") {
      return {
        item: {
          ...base,
          id,
          type: "compaction",
          driver: null,
          ...(entry.before === undefined ? {} : { beforeTokenCount: entry.before }),
          ...(entry.after === undefined ? {} : { afterTokenCount: entry.after }),
        },
        message: null,
      };
    }
    if (entry.kind === "context") {
      return {
        item: {
          ...base,
          id,
          title: entry.title,
          type: "dynamic_tool",
          toolName: "Context",
          input: {},
          output: entry.text,
        },
        message: null,
      };
    }
    const tool = {
      ...base,
      id,
      status: entry.failed ? ("failed" as const) : ("completed" as const),
      completedAt: DateTime.makeUnsafe(entry.doneAt ?? entry.at),
    };
    const name = entry.name.toLowerCase();
    const command = text(field(entry.input, "command"));
    if (name === "bash" && command !== undefined) {
      return {
        item: {
          ...tool,
          type: "command_execution",
          input: command,
          ...(entry.output === undefined ? {} : { output: entry.output }),
        },
        message: null,
      };
    }
    const filePath =
      text(field(entry.input, "file_path")) ?? text(field(entry.input, "notebook_path"));
    if (FILE_TOOLS.has(name) && filePath !== undefined) {
      return { item: { ...tool, type: "file_change", fileName: filePath }, message: null };
    }
    return {
      item: {
        ...tool,
        title:
          name === "read" && filePath !== undefined
            ? formatReadToolLabel(filePath)
            : (dynamicToolTitle(entry.name, entry.input) ?? null),
        type: "dynamic_tool",
        toolName: entry.name,
        input: entry.input,
        ...(entry.output === undefined ? {} : { output: entry.output }),
      },
      message: null,
    };
  });
}

/**
 * What a sync compares: the shown content of an item. Not its ordinal, which the thread sets on
 * first write, nor its timestamps.
 */
export function itemSignature(item: OrchestrationV2TurnItem): string {
  return JSON.stringify([
    item.type,
    item.status,
    item.title,
    field(item, "text"),
    field(item, "input"),
    field(item, "output"),
    field(item, "fileName"),
    field(item, "toolName"),
    field(item, "beforeTokenCount"),
    field(item, "afterTokenCount"),
  ]);
}

/** Whether `item` is a slot an earlier sync of `threadId` wrote. */
export function isHistorySlot(threadId: ThreadId, item: OrchestrationV2TurnItem): boolean {
  return (
    item.id.startsWith(`${FIRST_IMPORT_PREFIX}:${threadId}:`) ||
    item.id.startsWith(`${ITEM_PREFIX}:${threadId}:`)
  );
}

/**
 * A slot the history no longer fills, emptied into a withdrawn reply, which clients hide.
 * Projections keep every turn item, so this is how one leaves the timeline.
 */
export function withdrawnSlot(item: OrchestrationV2TurnItem): HistoryItem | null {
  if (item.type === "assistant_message" && item.status === "cancelled" && item.text === "") {
    return null;
  }
  const messageId =
    item.type === "assistant_message" || item.type === "user_message"
      ? item.messageId
      : MessageId.make(`${item.id}:withdrawn`);
  const at = item.updatedAt;
  return {
    item: {
      id: item.id,
      threadId: item.threadId,
      runId: null,
      nodeId: null,
      providerThreadId: null,
      providerTurnId: null,
      nativeItemRef: null,
      parentItemId: null,
      ordinal: item.ordinal,
      status: "cancelled",
      title: null,
      startedAt: item.startedAt,
      completedAt: item.completedAt,
      updatedAt: at,
      type: "assistant_message",
      messageId,
      text: "",
      streaming: false,
    },
    message: {
      createdBy: "agent",
      creationSource: "server",
      id: messageId,
      threadId: item.threadId,
      runId: null,
      nodeId: null,
      role: "assistant",
      text: "",
      attachments: [],
      streaming: false,
      createdAt: item.startedAt ?? at,
      updatedAt: at,
    },
  };
}
