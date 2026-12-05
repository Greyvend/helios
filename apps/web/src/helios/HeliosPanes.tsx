import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { GripVerticalIcon, Maximize2Icon, PanelRightIcon, XIcon } from "lucide-react";
import {
  type DragEvent,
  type KeyboardEvent,
  type PointerEvent,
  useEffect,
  useRef,
  useEffectEvent,
} from "react";

import ChatView from "~/components/ChatView";
import { BackgroundThreadContext } from "~/components/chat/backgroundThread";
import { ComposerHandleContext } from "~/composerHandleContext";
import { Button } from "~/components/ui/button";
import { Menu, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "~/components/ui/menu";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { useDiffPanelStore } from "~/diffPanelStore";
import type { SideChatParentPanel } from "~/lib/sideChatPane";
import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import { useRightPanelStore } from "~/rightPanelStore";
import { useQuietThreadShell } from "~/state/entities";
import { useEnvironmentShellStatus } from "~/state/shell";
import { buildThreadRouteParams, isThreadRouteSnapshotAuthoritative } from "~/threadRoutes";
import {
  closePane,
  focusPane,
  movePane,
  type Pane,
  type PaneLayout,
  paneKey,
  queuePaneRun,
  setPaneGrow,
} from "./panes";

const PANE_MIN_PX = 320;
const MAIN_MIN_PX = 280;
const DRAG_TYPE = "application/x-helios-pane";

const composerIn = (root: Element | null) =>
  root?.querySelector<HTMLElement>("[data-testid=composer-editor]") ?? null;

/** The main view's composer: the first one outside every pane. */
const mainComposer = () =>
  Array.from(document.querySelectorAll<HTMLElement>("[data-testid=composer-editor]")).find(
    (element) => element.closest("[data-helios-pane]") === null,
  ) ?? null;

export function HeliosPaneSwitch(props: {
  readonly panes: ReadonlyArray<Pane>;
  readonly selectedKey: string | null;
  readonly onSelect: (key: string | null) => void;
}) {
  const gt = useGT();
  const label = props.selectedKey === null ? gt("Side chat") : gt("Main view");
  if (props.panes.length === 1) {
    const pane = props.panes[0]!;
    return (
      <Button
        variant="ghost"
        size="xs"
        aria-label={label}
        onClick={() => props.onSelect(props.selectedKey === null ? paneKey(pane) : null)}
      >
        <PanelRightIcon />
        <span className="hidden min-[360px]:inline">{label}</span>
      </Button>
    );
  }
  return (
    <Menu>
      <MenuTrigger render={<Button variant="ghost" size="xs" />} aria-label={gt("Side chats")}>
        <PanelRightIcon />
        <span className="hidden min-[360px]:inline">{gt("Side chats")}</span>
      </MenuTrigger>
      <MenuPopup align="end">
        <MenuRadioGroup
          value={props.selectedKey ?? ""}
          onValueChange={(key) => props.onSelect(key === "" ? null : key)}
        >
          <MenuRadioItem value="">{gt("Main view")}</MenuRadioItem>
          {props.panes.map((pane) => (
            <PaneMenuItem key={paneKey(pane)} pane={pane} />
          ))}
        </MenuRadioGroup>
      </MenuPopup>
    </Menu>
  );
}

function PaneMenuItem({ pane }: { readonly pane: Pane }) {
  const gt = useGT();
  const shell = useQuietThreadShell(scopeThreadRef(pane.environmentId, pane.threadId));
  return <MenuRadioItem value={paneKey(pane)}>{shell?.title ?? gt("Thread")}</MenuRadioItem>;
}

/**
 * Threads open side by side with the main view, each a full chat with its own composer. Plain
 * navigation keeps replacing the main view; a thread moved there leaves its pane.
 */
export function HeliosPanes(props: {
  readonly layout: PaneLayout;
  readonly mainThreadRef: ScopedThreadRef | null;
  readonly hidden: boolean;
  readonly wide: boolean;
  readonly narrowPaneKey: string | null;
}) {
  const { layout, wide, narrowPaneKey } = props;
  const mainKey = props.mainThreadRef === null ? null : paneKey(props.mainThreadRef);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a thread the route moved into the main view leaves its pane in the persisted layout
  useEffect(() => {
    if (mainKey !== null) closePane(mainKey);
  }, [mainKey]);

  const onKeyDown = useEffectEvent((event: globalThis.KeyboardEvent) => {
    const mod = navigator.platform.startsWith("Mac") ? event.metaKey : event.ctrlKey;
    if (!mod || !event.altKey || event.shiftKey || layout.panes.length === 0) return;
    const keys = [null, ...layout.panes.map(paneKey)];
    const at = keys.indexOf(layout.focused);
    let next: string | null | undefined;
    if (event.key === "ArrowRight") next = keys[(at + 1) % keys.length];
    else if (event.key === "ArrowLeft") next = keys[(at - 1 + keys.length) % keys.length];
    else if (event.code === "KeyW" && layout.focused !== null) {
      event.preventDefault();
      closePane(layout.focused);
      mainComposer()?.focus();
      return;
    } else return;
    event.preventDefault();
    focusPane(next ?? null);
    (next == null
      ? mainComposer()
      : composerIn(document.querySelector(`[data-helios-pane="${CSS.escape(next)}"]`))
    )?.focus();
  });
  const onFocusIn = useEffectEvent((event: Event) => {
    if (!(event.target instanceof Element)) return;
    const pane = event.target.closest<HTMLElement>("[data-helios-pane]");
    if (pane !== null) focusPane(pane.dataset.heliosPane ?? null);
    else if (event.target.closest("[data-slot=sidebar-inset]") !== null) focusPane(null);
  });
  const active = layout.panes.length > 0 && !props.hidden && wide;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- pane shortcuts and focus tracking listen on the window, wherever focus is
  useEffect(() => {
    if (!active) return;
    const keydown = (event: globalThis.KeyboardEvent) => onKeyDown(event);
    const focusin = (event: Event) => onFocusIn(event);
    window.addEventListener("keydown", keydown, true);
    window.addEventListener("focusin", focusin, true);
    window.addEventListener("pointerdown", focusin, true);
    return () => {
      window.removeEventListener("keydown", keydown, true);
      window.removeEventListener("focusin", focusin, true);
      window.removeEventListener("pointerdown", focusin, true);
    };
  }, [active]);

  const stripRef = useRef<HTMLDivElement>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the main view's titlebar controls are fixed to the window's right edge; the strip moves that edge left by its own width
  useEffect(() => {
    const strip = stripRef.current;
    const wrapper = strip?.parentElement;
    if (!active || !strip || !wrapper) return;
    const base = getComputedStyle(document.documentElement)
      .getPropertyValue("--workspace-controls-right")
      .trim();
    const place = () =>
      wrapper.style.setProperty(
        "--workspace-controls-right",
        `calc(${base} + ${strip.getBoundingClientRect().width + 4}px)`,
      );
    place();
    const stop = observeResize(strip, place);
    return () => {
      stop();
      wrapper.style.removeProperty("--workspace-controls-right");
    };
  }, [active]);

  if (props.hidden) return null;
  const visiblePanes = wide
    ? layout.panes
    : layout.panes.filter((pane) => paneKey(pane) === narrowPaneKey);
  if (visiblePanes.length === 0) return null;
  const totalGrow = visiblePanes.reduce((sum, pane) => sum + pane.grow, 0);
  return (
    <>
      {wide ? <PaneDivider index={0} /> : null}
      <div
        ref={stripRef}
        data-helios-panes
        className={cn(
          "flex h-full min-h-0 min-w-0 overflow-x-auto overflow-y-hidden",
          !wide && "absolute inset-0",
        )}
        style={wide ? { flex: `${totalGrow} 1 0` } : undefined}
      >
        {visiblePanes.map((pane, index) => (
          <PaneSlot
            key={paneKey(pane)}
            pane={pane}
            index={index}
            focused={layout.focused === paneKey(pane)}
            wide={wide}
            grow={wide ? pane.grow / totalGrow : 1}
          />
        ))}
      </div>
    </>
  );
}

/** Widths during a drag: every pane's grow is its width against the main view's. */
function regrow(leftEl: HTMLElement, rightEl: HTMLElement, deltaPx: number) {
  const panes = Array.from(document.querySelectorAll<HTMLElement>("[data-helios-pane]"));
  const strip = document.querySelector<HTMLElement>("[data-helios-panes]");
  const main = strip?.previousElementSibling?.previousElementSibling as HTMLElement | null;
  if (!main) return;
  const widths = new Map<HTMLElement, number>(
    [main, ...panes].map((el) => [el, el.getBoundingClientRect().width]),
  );
  const leftMin = leftEl === main ? MAIN_MIN_PX : PANE_MIN_PX;
  const left = widths.get(leftEl) ?? 0;
  const right = widths.get(rightEl) ?? 0;
  const delta = Math.max(leftMin - left, Math.min(right - PANE_MIN_PX, deltaPx));
  widths.set(leftEl, left + delta);
  widths.set(rightEl, right - delta);
  const mainWidth = widths.get(main) ?? 1;
  setPaneGrow(
    new Map(panes.map((el) => [el.dataset.heliosPane ?? "", (widths.get(el) ?? 0) / mainWidth])),
  );
}

/** The handle between two panes (index 0: between the main view and the first pane). */
function PaneDivider({ index }: { readonly index: number }) {
  const gt = useGT();
  const sides = (handle: HTMLElement) => {
    const panes = Array.from(document.querySelectorAll<HTMLElement>("[data-helios-pane]"));
    const strip = document.querySelector<HTMLElement>("[data-helios-panes]");
    const left =
      index === 0 ? (handle.previousElementSibling as HTMLElement | null) : panes[index - 1];
    const right = panes[index];
    return left && right && strip ? { left, right } : null;
  };
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    const handle = event.currentTarget;
    const found = sides(handle);
    if (!found) return;
    event.preventDefault();
    handle.setPointerCapture(event.pointerId);
    let lastX = event.clientX;
    const move = (moveEvent: globalThis.PointerEvent) => {
      regrow(found.left, found.right, moveEvent.clientX - lastX);
      lastX = moveEvent.clientX;
    };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === "ArrowLeft" ? -32 : event.key === "ArrowRight" ? 32 : 0;
    const found = step === 0 ? null : sides(event.currentTarget);
    if (!found) return;
    event.preventDefault();
    regrow(found.left, found.right, step);
  };
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={gt("Resize panes")}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      className="relative z-10 -mx-0.5 w-1 shrink-0 cursor-col-resize bg-border outline-none hover:bg-ring/60 focus-visible:bg-ring"
    />
  );
}

function PaneSlot(props: {
  readonly pane: Pane;
  readonly index: number;
  readonly focused: boolean;
  readonly wide: boolean;
  readonly grow: number;
}) {
  return (
    <>
      {props.wide && props.index !== 0 ? <PaneDivider index={props.index} /> : null}
      <ThreadPane {...props} />
    </>
  );
}

function ThreadPane({
  pane,
  index,
  focused,
  wide,
  grow,
}: {
  readonly pane: Pane;
  readonly index: number;
  readonly focused: boolean;
  readonly wide: boolean;
  readonly grow: number;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const key = paneKey(pane);
  const threadRef = scopeThreadRef(pane.environmentId, pane.threadId);
  const shell = useQuietThreadShell(threadRef);
  const loaded = isThreadRouteSnapshotAuthoritative(useEnvironmentShellStatus(pane.environmentId));

  const openInMain = () =>
    void navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(threadRef) });
  // Its diff panel and terminal live in the main view, so those open the thread there.
  const parentPanel: SideChatParentPanel = {
    hostRef: threadRef,
    openToolDiff: (target) => {
      useDiffPanelStore.getState().selectToolCall(threadRef, target);
      useRightPanelStore.getState().open(threadRef, "diff");
      openInMain();
    },
    runShellCommand: (command) => {
      queuePaneRun(threadRef, command);
      openInMain();
    },
  };

  const onDrop = (event: DragEvent) => {
    const dragged = event.dataTransfer.getData(DRAG_TYPE);
    if (dragged === "" || dragged === key) return;
    event.preventDefault();
    movePane(dragged, index);
  };
  const title = shell?.title ?? gt("Thread");

  return (
    <section
      data-helios-pane={key}
      data-side-chat-pane={pane.threadId}
      aria-label={gt("Pane: {title}", { title })}
      className={cn(
        "flex h-full min-h-0 flex-col bg-background",
        wide && focused && "outline-1 -outline-offset-1 outline-ring/50",
      )}
      style={{ flex: `${grow} 1 0`, minWidth: wide ? PANE_MIN_PX : 0 }}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes(DRAG_TYPE)) event.preventDefault();
      }}
      onDrop={onDrop}
    >
      <header
        draggable={wide}
        onDragStart={(event) => {
          event.dataTransfer.setData(DRAG_TYPE, key);
          event.dataTransfer.effectAllowed = "move";
        }}
        className={cn(
          "flex h-9 shrink-0 items-center gap-1 border-b border-border pr-1 pl-1.5",
          wide && "cursor-grab active:cursor-grabbing",
          focused ? "bg-accent text-foreground" : "text-muted-foreground",
        )}
      >
        {wide ? <GripVerticalIcon aria-hidden className="size-3.5 shrink-0 opacity-60" /> : null}
        <button
          type="button"
          onClick={() =>
            composerIn(document.querySelector(`[data-helios-pane="${CSS.escape(key)}"]`))?.focus()
          }
          className="min-w-0 flex-1 cursor-pointer truncate text-left text-xs font-medium outline-none focus-visible:underline"
        >
          {title}
        </button>
        <SharedTooltipTrigger
          label={gt("Open in the main view")}
          render={
            <button
              type="button"
              aria-label={gt("Open in the main view")}
              onClick={openInMain}
              className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded text-muted-foreground outline-none hover:text-foreground focus-visible:text-foreground [&_svg]:size-3.5"
            />
          }
        >
          <Maximize2Icon />
        </SharedTooltipTrigger>
        <SharedTooltipTrigger
          label={gt("Close pane")}
          render={
            <button
              type="button"
              aria-label={gt("Close pane")}
              onClick={() => closePane(key)}
              className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded text-muted-foreground outline-none hover:text-foreground focus-visible:text-foreground [&_svg]:size-3.5"
            />
          }
        >
          <XIcon />
        </SharedTooltipTrigger>
      </header>
      {shell === null ? (
        <p className="p-3 text-xs text-muted-foreground">
          {loaded ? gt("This thread is no longer available.") : gt("Loading…")}
        </p>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <BackgroundThreadContext value>
            <ComposerHandleContext value={null}>
              <ChatView
                environmentId={pane.environmentId}
                threadId={pane.threadId}
                routeKind="server"
                embedded={parentPanel}
              />
            </ComposerHandleContext>
          </BackgroundThreadContext>
        </div>
      )}
    </section>
  );
}
