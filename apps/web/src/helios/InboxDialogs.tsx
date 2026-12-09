import {
  heliosMailMessageUrl,
  type HeliosInboxCreateInput,
  type HeliosInboxItem,
  type HeliosInboxState,
} from "@t3tools/contracts";
import { useGT } from "gt-react";
import { ArrowRightIcon, ArrowUpRightIcon, CheckIcon, MailIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogTitle,
} from "~/components/ui/dialog";
import { Input } from "~/components/ui/input";
import { Textarea } from "~/components/ui/textarea";
import { readLocalApi } from "~/localApi";
import { itemMeta, ReplyBox } from "./ListParts";
import { SourceIcon } from "./SourceIcon";

const httpsLink = (raw: string | null) => {
  if (raw === null) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
};

export function InboxDetailsDialog(props: {
  readonly item: HeliosInboxItem;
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
  const [replying, setReplying] = useState(false);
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
  const hasBody =
    summary !== null ||
    action !== undefined ||
    item.decision !== undefined ||
    suggestions.length > 0 ||
    props.onReply !== undefined ||
    notice;
  const hasFooter =
    hasThread || canManage || canOpenMail || url !== null || props.onStartThread !== undefined;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
    >
      <DialogContent bottomStickOnMobile={false}>
        <DialogHeader className="shrink-0">
          <div className="me-6 flex flex-col gap-2.5">
            <DialogDescription>
              <span className="flex items-start gap-2 wrap-anywhere text-xs leading-5">
                <span aria-hidden="true" className="flex h-5 items-center">
                  <SourceIcon source={item.source} className="size-3.5" />
                </span>
                <span>{itemMeta(item, gt`Urgent`)}</span>
              </span>
            </DialogDescription>
            <DialogTitle>
              <span className="tracking-tight sm:text-2xl">{item.title}</span>
            </DialogTitle>
          </div>
        </DialogHeader>
        {hasBody ? (
          <DialogPanel>
            <div className="space-y-4 pb-4 wrap-anywhere text-sm leading-relaxed">
              {summary === null ? null : (
                <p className="rounded-xl border border-border/60 bg-foreground/4 px-3.5 py-3 leading-relaxed whitespace-pre-wrap sm:px-4 sm:py-3.5 sm:text-base">
                  {summary}
                </p>
              )}
              {action === undefined ? null : (
                <div className="space-y-1">
                  <h3 className="font-semibold">{gt`What you need to do`}</h3>
                  <p className="whitespace-pre-wrap text-muted-foreground">{action}</p>
                </div>
              )}
              {item.decision === undefined ? null : (
                <div className="space-y-1">
                  <h3 className="font-semibold">{gt`Decision`}</h3>
                  <p className="whitespace-pre-wrap text-muted-foreground">{item.decision}</p>
                </div>
              )}
              {suggestions.length > 0 ? (
                <div className="space-y-1">
                  <h3 className="font-semibold">
                    {props.onReply === undefined ? gt`Suggested actions` : gt`Answer with`}
                  </h3>
                  {props.onReply === undefined ? (
                    <ul className="list-disc space-y-1 pl-5 text-muted-foreground marker:text-primary">
                      {suggestions.map((suggestion) => (
                        <li key={suggestion}>{suggestion}</li>
                      ))}
                    </ul>
                  ) : (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {suggestions.map((suggestion) => (
                        <Button
                          key={suggestion}
                          size="sm-multiline"
                          variant="outline"
                          disabled={replying}
                          onClick={async () => {
                            setReplying(true);
                            if (await props.onReply?.(suggestion)) props.onClose();
                            else setReplying(false);
                          }}
                        >
                          {suggestion}
                        </Button>
                      ))}
                    </div>
                  )}
                </div>
              ) : null}
              {notice ? <p role="status">{gt`Couldn’t open the message in Mail.`}</p> : null}
              {props.onReply === undefined ? null : (
                <ReplyBox
                  onSend={props.onReply}
                  onClose={props.onClose}
                  placeholder={gt`Answer the thread`}
                />
              )}
            </div>
          </DialogPanel>
        ) : null}
        {hasFooter ? (
          <div className="shrink-0 border-t border-border/60">
            <DialogFooter variant="bare" className="flex-row flex-wrap items-center justify-end">
              {hasThread ? (
                <Button
                  size="multiline"
                  variant={canManage ? "secondary" : "default"}
                  onClick={props.onOpenThread}
                >
                  {gt`Open thread`}
                  <ArrowRightIcon aria-hidden="true" className="rtl:rotate-180" />
                </Button>
              ) : null}
              {canOpenMail ? (
                <Button
                  size="sm-multiline"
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
                  size="sm-multiline"
                  variant="ghost"
                  render={<a href={url} target="_blank" rel="noreferrer" />}
                >
                  {gt`Open source`}
                  <ArrowUpRightIcon aria-hidden="true" />
                </Button>
              )}
              {props.onStartThread === undefined ? null : (
                <Button
                  size="sm-multiline"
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
                  <Button
                    size="sm-multiline"
                    variant="ghost-muted"
                    onClick={() => props.onState("dismissed")}
                  >
                    {gt`Dismiss`}
                  </Button>
                  {item.state === "later" ? (
                    <Button
                      size="sm-multiline"
                      variant="ghost"
                      onClick={() => props.onState("open")}
                    >
                      {gt`Move to Inbox`}
                    </Button>
                  ) : (
                    <Button
                      size="sm-multiline"
                      variant="ghost"
                      onClick={() => props.onState("later")}
                    >
                      {gt`Later`}
                    </Button>
                  )}
                  <Button size="multiline" onClick={() => props.onState("done")}>
                    <CheckIcon aria-hidden="true" />
                    {gt`Done`}
                  </Button>
                </>
              ) : null}
            </DialogFooter>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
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
