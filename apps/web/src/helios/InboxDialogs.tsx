import {
  heliosMailMessageUrl,
  type HeliosInboxCreateInput,
  type HeliosInboxItem,
  type HeliosInboxState,
} from "@t3tools/contracts";
import { useGT } from "gt-react";
import { ArrowRightIcon, ArrowUpIcon, ArrowUpRightIcon, CheckIcon, MailIcon } from "lucide-react";
import { useState } from "react";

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
import { Textarea } from "~/components/ui/textarea";
import { readLocalApi } from "~/localApi";
import { itemMeta, RiskBadge } from "./ListParts";
import { SourceIcon, sourceLabel } from "./SourceIcon";
import { isThreadWork, timeAgo } from "./state";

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
 * One To-do item as a short conversation: the thread's (or source's) report is its message, and the
 * reply composer below answers it, with the suggested answers as one-click replies.
 */
export function InboxDetailsDialog(props: {
  readonly item: HeliosInboxItem;
  /** The title of the item's thread, which signs its message. */
  readonly threadTitle?: string | undefined;
  readonly onClose: () => void;
  readonly onOpenThread: () => void;
  readonly onStartThread?: () => Promise<boolean>;
  /** Sends Serge's words to the item's thread. */
  readonly onReply?: (text: string) => Promise<boolean>;
  readonly onState: (state: HeliosInboxState) => void;
}) {
  const gt = useGT();
  const { item } = props;
  const [notice, setNotice] = useState(false);
  const [starting, setStarting] = useState(false);
  const url = httpsLink(item.url);
  const shell = readLocalApi()?.shell;
  const mail =
    item.source === "gmail" && item.mailMessageId !== undefined
      ? heliosMailMessageUrl(item.mailMessageId)
      : null;
  const summary = item.summary ?? item.quote;
  const hasThread = item.threadId !== null || item.source === "claude";
  // A pending question or approval closes only in its thread; a thread's ask can be closed here.
  const canManage = !item.id.startsWith("helios:request:");
  const action = item.action === item.title ? undefined : item.action;
  const suggestions = [...new Set(item.suggestions)];
  const canOpenMail = mail !== null && shell !== undefined;
  const author = props.threadTitle ?? item.who ?? sourceLabel(item.source);
  const meta = isThreadWork(item) ? gt`Waiting on you` : itemMeta(item, gt`Urgent`);
  const hasMessage = summary !== null || action !== undefined || item.decision !== undefined;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
    >
      <DialogContent bottomStickOnMobile={false}>
        <div className="shrink-0 px-5 pt-4 pb-3.5">
          <DialogDescription render={<div />}>
            <span className="me-8 flex flex-wrap items-center gap-2 text-xs">
              {item.risk == null ? null : <RiskBadge risk={item.risk} />}
              <span className="wrap-anywhere">{meta}</span>
            </span>
          </DialogDescription>
          <DialogTitle>
            <span className="mt-1.5 block font-semibold text-base leading-snug tracking-tight">
              {item.title}
            </span>
          </DialogTitle>
        </div>
        {hasMessage || props.onReply !== undefined || suggestions.length > 0 ? (
          <div className="min-h-0 overflow-y-auto border-t border-border/60 px-5 pt-4 pb-5">
            {hasMessage ? (
              <div className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-2.5">
                <span
                  aria-hidden="true"
                  className="flex size-6 items-center justify-center rounded-full bg-info/16 font-semibold text-info text-xs"
                >
                  {props.threadTitle === undefined ? (
                    <SourceIcon source={item.source} className="size-3.5" />
                  ) : (
                    props.threadTitle.trim().charAt(0).toUpperCase()
                  )}
                </span>
                <div className="min-w-0">
                  <p className="flex items-baseline gap-1.5 text-xs leading-6">
                    <span className="truncate font-semibold">{author}</span>
                    <span className="shrink-0 text-muted-foreground text-xs">
                      {timeAgo(item.at)}
                    </span>
                  </p>
                  {summary === null ? null : (
                    <div className="wrap-anywhere text-sm text-foreground/85 leading-relaxed">
                      <p className="whitespace-pre-wrap">{summary}</p>
                    </div>
                  )}
                  {action === undefined ? null : (
                    <MessageField label={gt`What you need to do`} text={action} />
                  )}
                  {item.decision === undefined ? null : (
                    <MessageField label={gt`Decision`} text={item.decision} />
                  )}
                </div>
              </div>
            ) : null}
            {props.onReply === undefined ? (
              suggestions.length > 0 ? (
                <div className="mt-4 space-y-1 text-sm">
                  <h3 className="font-medium text-muted-foreground text-xs">
                    {gt`Suggested actions`}
                  </h3>
                  <ul className="list-disc space-y-1 pl-5 marker:text-primary">
                    {suggestions.map((suggestion) => (
                      <li key={suggestion}>{suggestion}</li>
                    ))}
                  </ul>
                </div>
              ) : null
            ) : (
              <>
                {hasMessage ? (
                  <div aria-hidden="true" className="ms-3 h-4 border-s border-border/70" />
                ) : null}
                <div className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-2.5">
                  <span
                    aria-hidden="true"
                    className="mt-1 flex size-6 items-center justify-center rounded-full bg-success/16 font-semibold text-success text-xs"
                  >
                    {gt({ context: "avatar letter for the user, from You" })`Y`}
                  </span>
                  <ThreadReply
                    suggestions={suggestions}
                    onSend={props.onReply}
                    onClose={props.onClose}
                  />
                </div>
              </>
            )}
            {notice ? (
              <p role="status" className="mt-3 text-sm">
                {gt`Couldn’t open the message in Mail.`}
              </p>
            ) : null}
          </div>
        ) : null}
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
              disabled={starting}
              onClick={async () => {
                setStarting(true);
                if (await props.onStartThread?.()) props.onClose();
                else setStarting(false);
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

function MessageField(props: { readonly label: string; readonly text: string }) {
  return (
    <div className="mt-2.5 text-sm leading-relaxed">
      <p className="font-medium text-muted-foreground text-xs">{props.label}</p>
      <p className="wrap-anywhere whitespace-pre-wrap">{props.text}</p>
    </div>
  );
}

/** The reply composer: suggested answers sit above the field and each sends itself. */
function ThreadReply(props: {
  readonly suggestions: ReadonlyArray<string>;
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
  return (
    <div className="rounded-lg border border-border/70 bg-foreground/3 focus-within:border-ring/60">
      {props.suggestions.length === 0 ? null : (
        <div className="flex flex-wrap gap-1.5 px-2.5 pt-2.5">
          {props.suggestions.map((suggestion) => (
            <Button
              key={suggestion}
              size="xs"
              variant="outline"
              disabled={sending}
              onClick={() => void send(suggestion)}
            >
              {suggestion}
            </Button>
          ))}
        </div>
      )}
      <textarea
        autoFocus
        rows={2}
        value={text}
        disabled={sending}
        aria-label={gt`Reply to the thread`}
        placeholder={gt`Reply to the thread…`}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            void send(text);
          }
        }}
        className="block w-full resize-none bg-transparent px-3 pt-2 text-sm leading-relaxed outline-none placeholder:text-muted-foreground"
      />
      <div className="flex justify-end px-1.5 pb-1.5">
        <Button
          size="icon-xs"
          aria-label={gt`Send`}
          disabled={sending || text.trim() === ""}
          onClick={() => void send(text)}
        >
          <ArrowUpIcon aria-hidden="true" />
        </Button>
      </div>
    </div>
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
