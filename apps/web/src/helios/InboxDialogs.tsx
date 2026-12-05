import {
  heliosMailMessageUrl,
  type HeliosInboxCreateInput,
  type HeliosInboxItem,
  type HeliosInboxState,
} from "@t3tools/contracts";
import { useGT } from "gt-react";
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
import { itemMeta } from "./ListParts";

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
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{item.title}</DialogTitle>
          <DialogDescription>{itemMeta(item, gt("Urgent"))}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 break-words text-sm">
          {summary === null ? null : <p className="whitespace-pre-wrap">{summary}</p>}
          <div>
            <h3 className="font-medium">{gt("What you need to do")}</h3>
            <p className="whitespace-pre-wrap">{item.action ?? item.title}</p>
          </div>
          {item.decision === undefined ? null : (
            <div>
              <h3 className="font-medium">{gt("Decision")}</h3>
              <p className="whitespace-pre-wrap">{item.decision}</p>
            </div>
          )}
          {item.suggestions?.length ? (
            <div>
              <h3 className="font-medium">{gt("Suggested actions")}</h3>
              <ul className="list-disc pl-5">
                {[...new Set(item.suggestions)].map((suggestion) => (
                  <li key={suggestion}>{suggestion}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {notice ? <p role="status">{gt("Couldn’t open the message in Mail.")}</p> : null}
        </div>
        <DialogFooter className="flex-wrap">
          {item.threadId !== null || item.source === "claude" ? (
            <Button variant="outline" onClick={props.onOpenThread}>
              {gt("Open thread")}
            </Button>
          ) : null}
          {mail !== null && shell !== undefined ? (
            <Button
              variant="outline"
              onClick={async () => {
                const opened = await shell.openExternal(mail).catch(() => false);
                setNotice(!opened);
              }}
            >
              {gt("Open in Mail")}
            </Button>
          ) : null}
          {url === null ? null : (
            <Button variant="outline" render={<a href={url} target="_blank" rel="noreferrer" />}>
              {gt("Open source")}
            </Button>
          )}
          {props.onStartThread === undefined ? null : (
            <Button
              variant="outline"
              disabled={starting}
              onClick={async () => {
                setStarting(true);
                if (await props.onStartThread?.()) props.onClose();
                else setStarting(false);
              }}
            >
              {gt("Start a thread")}
            </Button>
          )}
          {item.source === "helios" ? null : (
            <>
              <Button variant="outline" onClick={() => props.onState("dismissed")}>
                {gt("Dismiss")}
              </Button>
              {item.state === "later" ? (
                <Button variant="outline" onClick={() => props.onState("open")}>
                  {gt("Move to Inbox")}
                </Button>
              ) : (
                <Button variant="outline" onClick={() => props.onState("later")}>
                  {gt("Later")}
                </Button>
              )}
              <Button onClick={() => props.onState("done")}>{gt("Done")}</Button>
            </>
          )}
        </DialogFooter>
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
          <DialogTitle>{gt("Add to Inbox")}</DialogTitle>
          <DialogDescription>{gt("Save a to-do without starting a chat.")}</DialogDescription>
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
            {gt("Title")}
            <Input name="title" required maxLength={100} />
          </label>
          <label className="block">
            {gt("Summary")}
            <Textarea name="summary" rows={2} />
          </label>
          <label className="block">
            {gt("What you need to do")}
            <Input name="action" />
          </label>
          <label className="block">
            {gt("Decision")}
            <Input name="decision" />
          </label>
          <label className="block">
            {gt("Suggested actions, one per line")}
            <Textarea name="suggestions" rows={2} />
          </label>
          <label className="block">
            {gt("Source link")}
            <Input name="url" type="url" placeholder="https://" />
          </label>
          {error ? (
            <p role="alert">
              {gt("Couldn’t save the item. Check the title and HTTPS link, then try again.")}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={saving} onClick={props.onClose}>
              {gt("Cancel")}
            </Button>
            <Button type="submit" disabled={saving}>
              {gt("Save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
