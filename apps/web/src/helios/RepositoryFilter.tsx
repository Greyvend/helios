import { FolderGit2Icon, XIcon } from "lucide-react";
import { useGT } from "gt-react";
import { useState, useSyncExternalStore } from "react";

import { Button } from "~/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "~/components/ui/empty";
import {
  Menu,
  MenuCheckboxItem,
  MenuItem,
  MenuPopup,
  MenuSearchInput,
  MenuSeparator,
  MenuTrigger,
} from "~/components/ui/menu";

const STORAGE_KEY = "helios.pullRequests.repositories.v1";
const SEARCH_FROM = 8;

function read(): ReadonlyArray<string> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((value) => typeof value === "string") : [];
  } catch {
    return [];
  }
}

let selected = read();
const listeners = new Set<() => void>();
const store = {
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  snapshot: () => selected,
};

export function setRepositoryFilter(next: ReadonlyArray<string>) {
  selected = next;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage can be off; the choice still holds for this session.
  }
  for (const listener of listeners) listener();
}

interface Grouped<Entry> {
  readonly entries: ReadonlyArray<Entry>;
}

/**
 * Narrows the pull request list to the repositories Serge picked, remembered on this device.
 * Nothing picked shows every repository. Counts are of the list before this filter.
 */
export function useRepositoryFilter<
  Entry extends { readonly repository: string },
  Group extends Grouped<Entry>,
>(groups: ReadonlyArray<Group>) {
  const chosen = useSyncExternalStore(store.subscribe, store.snapshot);
  const counts = new Map<string, number>();
  for (const group of groups) {
    for (const entry of group.entries) {
      counts.set(entry.repository, (counts.get(entry.repository) ?? 0) + 1);
    }
  }
  // A picked repository stays listed when nothing in it shows, so it can be unpicked.
  for (const repository of chosen) if (!counts.has(repository)) counts.set(repository, 0);
  const repositories = [...counts.keys()].toSorted((left, right) => left.localeCompare(right));

  const keep = new Set(chosen);
  const filtered =
    keep.size === 0
      ? groups
      : groups
          .map((group) => ({
            ...group,
            entries: group.entries.filter((entry) => keep.has(entry.repository)),
          }))
          .filter((group) => group.entries.length > 0);
  const hidAll = keep.size > 0 && filtered.length === 0 && groups.some((g) => g.entries.length > 0);

  return {
    groups: filtered,
    control: <RepositoryFilterMenu repositories={repositories} counts={counts} chosen={chosen} />,
    empty: hidAll ? <RepositoryFilterEmpty count={chosen.length} /> : null,
  };
}

function RepositoryFilterMenu(props: {
  readonly repositories: ReadonlyArray<string>;
  readonly counts: ReadonlyMap<string, number>;
  readonly chosen: ReadonlyArray<string>;
}) {
  const gt = useGT();
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const visible = props.repositories.filter((repository) =>
    repository.toLowerCase().includes(needle),
  );
  const chosen = new Set(props.chosen);
  const label =
    props.chosen.length === 0
      ? gt("All repositories")
      : props.chosen.length === 1
        ? props.chosen[0]!.split("/").at(-1)!
        : gt("{count} repositories", { count: props.chosen.length });
  return (
    <Menu onOpenChange={(open) => (open ? undefined : setQuery(""))}>
      <MenuTrigger
        render={<Button variant="outline" />}
        aria-label={gt("Filter by repository: {value}", { value: label })}
        className="min-w-0"
      >
        <FolderGit2Icon aria-hidden className="size-4" />
        <span className="max-w-40 truncate">{label}</span>
      </MenuTrigger>
      <MenuPopup align="start" side="bottom" className="max-h-96">
        {props.repositories.length >= SEARCH_FROM ? (
          <MenuSearchInput
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
            placeholder={gt("Search repositories")}
            aria-label={gt("Search repositories")}
          />
        ) : null}
        <MenuCheckboxItem
          checked={chosen.size === 0}
          onCheckedChange={() => setRepositoryFilter([])}
        >
          {gt("All repositories")}
        </MenuCheckboxItem>
        <MenuSeparator />
        {visible.length === 0 ? (
          <MenuItem disabled>{gt("No matching repositories.")}</MenuItem>
        ) : null}
        {visible.map((repository) => (
          <MenuCheckboxItem
            key={repository}
            checked={chosen.has(repository)}
            onCheckedChange={(on) =>
              setRepositoryFilter(
                on
                  ? [...props.chosen, repository]
                  : props.chosen.filter((value) => value !== repository),
              )
            }
          >
            <span className="flex min-w-0 items-center gap-2">
              <span className="min-w-0 flex-1 truncate">{repository}</span>
              <span className="shrink-0 text-muted-foreground text-xs tabular-nums">
                {props.counts.get(repository) ?? 0}
              </span>
            </span>
          </MenuCheckboxItem>
        ))}
      </MenuPopup>
    </Menu>
  );
}

function RepositoryFilterEmpty({ count }: { readonly count: number }) {
  const gt = useGT();
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>
          {count === 1
            ? gt("No pull requests in this repository")
            : gt("No pull requests in these repositories")}
        </EmptyTitle>
        <EmptyDescription>
          {gt(
            "The other filters still apply. Clear the repository filter to see every repository.",
          )}
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button size="sm" variant="outline" onClick={() => setRepositoryFilter([])}>
          <XIcon className="size-3.5" />
          {gt("Clear repository filter")}
        </Button>
      </EmptyContent>
    </Empty>
  );
}
