import {
  heliosMailMessageUrl,
  type HeliosInboxCreateInput,
  type HeliosInboxItem,
  type HeliosInboxState,
} from "@t3tools/contracts";
import { useGT } from "gt-react";
import {
  ArrowRightIcon,
  ArrowUpIcon,
  ArrowUpRightIcon,
  CheckIcon,
  CornerDownLeftIcon,
  MailIcon,
  PencilIcon,
} from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import ChatMarkdown from "~/components/ChatMarkdown";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import { Input } from "~/components/ui/input";
import { Kbd } from "~/components/ui/kbd";
import { Textarea } from "~/components/ui/textarea";
import { readLocalApi } from "~/localApi";
import { itemMeta, RiskBadge } from "./ListParts";
import { SourceIcon } from "./SourceIcon";
import { canTriageInboxItem, isThreadWork, timeAgo } from "./state";

const LIST_OR_TABLE = /^\s*(?:[-*+]\s|\d+[.)]\s|\|)/;

/**
 * Agents write a summary as plain lines ("Impact: …"); markdown would run them into one block.
 * Each line becomes its own paragraph with its leading label in bold. Lists and tables keep their
 * rows together, and fenced code is left as written.
 */
const summaryMarkdown = (text: string) => {
  if (text.includes("```")) return text;
  const lines = text
    .split("\n")
    .map((line) => line.replace(/^([A-Z][\w '/-]{0,30}):(?=\s)/, "**$1:**"));
  return lines.reduce(
    (out, line, index) =>
      index === 0
        ? line
        : `${out}${LIST_OR_TABLE.test(line) && LIST_OR_TABLE.test(lines[index - 1] ?? "") ? "\n" : "\n\n"}${line}`,
    "",
  );
};

const httpsLink = (raw: string | null) => {
  if (raw === null) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
};

/**
 * One To-do item as a peek: the report first, then the answers. Only the report scrolls, so the
 * answers and the actions stay on screen at any length.
 */
export function InboxDetailsDialog(props: {
  readonly item: HeliosInboxItem;
  /** The title of the item's thread, shown above the item's title. */
  readonly threadTitle?: string | undefined;
  readonly onClose: () => void;
  readonly onOpenThread: () => void;
  /** Opens a new thread for the item; false when it could not. */
  readonly onStartThread?: () => boolean;
  /** Sends Serge's words to the item's thread. */
  readonly onReply?: (text: string) => Promise<boolean>;
  readonly onState: (state: HeliosInboxState) => void;
}) {
  const gt = useGT();
  const { item } = props;
  const [notice, setNotice] = useState(false);
  // The window itself takes focus, so a link in the report does not open its card on arrival.
  const top = useRef<HTMLDivElement>(null);
  const url = httpsLink(item.url);
  const shell = readLocalApi()?.shell;
  const mail =
    item.source === "gmail" && item.mailMessageId !== undefined
      ? heliosMailMessageUrl(item.mailMessageId)
      : null;
  const summary = item.summary ?? item.quote;
  const hasThread = item.threadId !== null || item.source === "claude";
  const canManage = canTriageInboxItem(item);
  const action = item.action === item.title ? undefined : item.action;
  const suggestions = [...new Set(item.suggestions)];
  const canOpenMail = mail !== null && shell !== undefined;
  const origin =
    isThreadWork(item) && props.threadTitle !== undefined
      ? `${props.threadTitle} · ${timeAgo(item.at)}`
      : itemMeta(item, gt`Urgent`);
  const replies = props.onReply !== undefined;
  const hasBody =
    summary !== null ||
    action !== undefined ||
    (!replies && (item.decision !== undefined || suggestions.length > 0)) ||
    notice;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
    >
      <DialogContent bottomStickOnMobile={false} className="max-w-2xl" initialFocus={top}>
        <div ref={top} tabIndex={-1} className="shrink-0 px-6 pt-5 pb-3 outline-none">
          <DialogDescription render={<div />}>
            <span className="me-8 flex min-w-0 items-center gap-2 text-xs">
              <SourceIcon source={item.source} className="size-3.5 shrink-0" />
              <span className="truncate">{origin}</span>
              {item.risk == null ? null : <RiskBadge risk={item.risk} />}
            </span>
          </DialogDescription>
          <DialogTitle>
            <span className="mt-2 block text-pretty font-semibold text-lg leading-snug tracking-tight">
              {item.title}
            </span>
          </DialogTitle>
        </div>
        {hasBody ? (
          <div className="min-h-16 flex-1 overflow-y-auto px-6 pb-5">
            {summary === null ? null : (
              <ChatMarkdown
                text={summaryMarkdown(summary)}
                cwd={undefined}
                className="text-foreground/90"
              />
            )}
            {action === undefined ? null : (
              <Callout label={gt`What you need to do`} text={action} />
            )}
            {replies || item.decision === undefined ? null : (
              <Callout label={gt`Decision`} text={item.decision} />
            )}
            {replies || suggestions.length === 0 ? null : (
              <div className="mt-4 text-sm">
                <h3 className="mb-1 font-medium text-muted-foreground text-xs">
                  {gt`Suggested actions`}
                </h3>
                <ul className="list-disc space-y-0.5 ps-5 marker:text-muted-foreground">
                  {suggestions.map((suggestion) => (
                    <li key={suggestion}>{suggestion}</li>
                  ))}
                </ul>
              </div>
            )}
            {notice ? (
              <p role="status" className="mt-3 text-sm">
                {gt`Couldn’t open the message in Mail.`}
              </p>
            ) : null}
          </div>
        ) : null}
        {props.onReply === undefined ? null : (
          <Answers
            question={item.decision}
            answers={suggestions}
            onSend={props.onReply}
            onClose={props.onClose}
          />
        )}
        <div className="flex shrink-0 flex-wrap items-center gap-1 border-t border-border/60 px-3 py-2">
          {hasThread ? (
            <Button
              size="sm"
              variant={canManage ? "ghost" : "default"}
              onClick={props.onOpenThread}
            >
              {gt`Open thread`}
              <ArrowRightIcon aria-hidden="true" className="rtl:rotate-180" />
            </Button>
          ) : null}
          {canOpenMail ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={async () => {
                const opened = await shell.openExternal(mail).catch(() => false);
                setNotice(!opened);
              }}
            >
              <MailIcon aria-hidden="true" />
              {gt`Open in Mail`}
            </Button>
          ) : null}
          {url === null ? null : (
            <Button
              size="sm"
              variant="ghost"
              render={<a href={url} target="_blank" rel="noreferrer" />}
            >
              {gt`Open source`}
              <ArrowUpRightIcon aria-hidden="true" />
            </Button>
          )}
          {props.onStartThread === undefined ? null : (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                if (props.onStartThread?.()) props.onClose();
              }}
            >
              {gt`Start a thread`}
            </Button>
          )}
          {canManage ? (
            <>
              <span className="flex-1" />
              <Button size="sm" variant="ghost-muted" onClick={() => props.onState("dismissed")}>
                {gt`Dismiss`}
              </Button>
              {item.state === "later" ? (
                <Button size="sm" variant="ghost" onClick={() => props.onState("open")}>
                  {gt`Move to Inbox`}
                </Button>
              ) : (
                <Button size="sm" variant="ghost" onClick={() => props.onState("later")}>
                  {gt`Later`}
                </Button>
              )}
              <Button size="sm" variant="outline" onClick={() => props.onState("done")}>
                <CheckIcon aria-hidden="true" />
                {gt`Done`}
              </Button>
            </>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Callout(props: { readonly label: string; readonly text: string }) {
  return (
    <div className="mt-4 rounded-lg border border-border/60 bg-muted/40 px-3.5 py-2.5 text-sm">
      <p className="mb-0.5 font-medium text-muted-foreground text-xs">{props.label}</p>
      <ChatMarkdown text={props.text} cwd={undefined} />
    </div>
  );
}

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || target.closest("input, textarea, select") !== null);

/** The thread's question, its suggested answers (1–9 send one) and a one-line answer of Serge's own. */
function Answers(props: {
  readonly question: string | undefined;
  readonly answers: ReadonlyArray<string>;
  readonly onSend: (text: string) => Promise<boolean>;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const send = async (value: string) => {
    if (sending || value.trim() === "") return;
    setSending(true);
    if (await props.onSend(value.trim())) props.onClose();
    else setSending(false);
  };
  const onDigit = useEffectEvent((event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey || isTyping(event.target)) return;
    const answer = /^[1-9]$/.test(event.key) ? props.answers[Number(event.key) - 1] : undefined;
    if (answer === undefined) return;
    event.preventDefault();
    void send(answer);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- number keys answer from anywhere in the window
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => onDigit(event);
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, []);
  return (
    <section
      aria-label={gt`Answer`}
      className="max-h-96 shrink-0 overflow-y-auto border-t border-border/60 bg-muted/30 px-4 py-3"
    >
      {props.question === undefined ? null : (
        <p className="wrap-anywhere px-2 pb-2 font-medium text-sm leading-snug">{props.question}</p>
      )}
      {props.answers.map((answer, index) => (
        <button
          key={answer}
          type="button"
          disabled={sending}
          onClick={() => void send(answer)}
          className="group flex min-h-8 w-full items-center gap-2.5 rounded-md px-2 py-1 text-start text-sm outline-none hover:bg-accent focus-visible:bg-accent disabled:opacity-60"
        >
          {index < 9 ? <Kbd>{index + 1}</Kbd> : <span className="w-5 shrink-0" />}
          <span className="line-clamp-2 min-w-0 flex-1 leading-snug">{answer}</span>
          <CornerDownLeftIcon
            aria-hidden="true"
            className="size-3.5 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"
          />
        </button>
      ))}
      <div className="flex h-8 items-center gap-2.5 rounded-md px-2 focus-within:bg-accent/60">
        <PencilIcon aria-hidden="true" className="mx-0.5 size-4 shrink-0 text-muted-foreground" />
        <input
          value={text}
          disabled={sending}
          aria-label={gt`Your own answer`}
          placeholder={
            props.answers.length === 0 ? gt`Reply to the thread…` : gt`Write your own answer…`
          }
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void send(text);
            }
          }}
          className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
        />
        {text.trim() === "" ? null : (
          <Button
            size="icon-xs"
            aria-label={gt`Send`}
            disabled={sending}
            onClick={() => void send(text)}
          >
            <ArrowUpIcon aria-hidden="true" />
          </Button>
        )}
      </div>
    </section>
  );
}

export function InboxCreateDialog(props: {
  readonly onClose: () => void;
  readonly onSave: (input: HeliosInboxCreateInput) => Promise<boolean>;
}) {
  const gt = useGT();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) props.onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{gt`Add to Inbox`}</DialogTitle>
          <DialogDescription>{gt`Save a to-do without starting a chat.`}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3 text-sm"
          onSubmit={async (event) => {
            event.preventDefault();
            const fields = new FormData(event.currentTarget);
            const read = (key: string) => String(fields.get(key) ?? "").trim();
            const { title, summary, action, decision, url } = Object.fromEntries(
              ["title", "summary", "action", "decision", "url"].map((key) => [key, read(key)]),
            );
            if (!title || (url && httpsLink(url) === null)) {
              setError(true);
              return;
            }
            setError(false);
            setSaving(true);
            const saved = await props.onSave({
              title,
              ...(summary ? { summary } : {}),
              ...(action ? { action } : {}),
              ...(decision ? { decision } : {}),
              ...(url ? { url } : {}),
              suggestions: read("suggestions")
                .split("\n")
                .map((line) => line.trim())
                .filter(Boolean),
            });
            if (saved) props.onClose();
            else {
              setSaving(false);
              setError(true);
            }
          }}
        >
          <label className="block">
            {gt`Title`}
            <Input name="title" required maxLength={100} />
          </label>
          <label className="block">
            {gt`Summary`}
            <Textarea name="summary" rows={2} />
          </label>
          <label className="block">
            {gt`What you need to do`}
            <Input name="action" />
          </label>
          <label className="block">
            {gt`Decision`}
            <Input name="decision" />
          </label>
          <label className="block">
            {gt`Suggested actions, one per line`}
            <Textarea name="suggestions" rows={2} />
          </label>
          <label className="block">
            {gt`Source link`}
            <Input name="url" type="url" placeholder="https://" />
          </label>
          {error ? (
            <p role="alert">
              {gt`Couldn’t save the item. Check the title and HTTPS link, then try again.`}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={saving} onClick={props.onClose}>
              {gt`Cancel`}
            </Button>
            <Button type="submit" disabled={saving}>
              {gt`Save`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
