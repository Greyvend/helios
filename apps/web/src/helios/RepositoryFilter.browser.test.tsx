import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../test/render";
import "../index.css";
import { setRepositoryFilter, useRepositoryFilter } from "./RepositoryFilter";

const pr = (repository: string, number: number) => ({ repository, number });
const GROUPS = [
  { key: "authored", entries: [pr("acme/api", 1), pr("acme/web", 2), pr("acme/api", 3)] },
  { key: "others", entries: [pr("acme/infra", 4)] },
];

function List({ groups }: { readonly groups: typeof GROUPS }) {
  const filter = useRepositoryFilter(groups);
  return (
    <div>
      {filter.control}
      {filter.empty ??
        filter.groups.flatMap((group) =>
          group.entries.map((entry) => <p key={entry.number}>PR {entry.number}</p>),
        )}
    </div>
  );
}

// The choice is module state kept in localStorage; each test starts and ends with none.
const freshFilter = (initial: ReadonlyArray<string> = []) => {
  setRepositoryFilter(initial);
  return { [Symbol.dispose]: () => setRepositoryFilter([]) };
};

it("narrows the list to the picked repositories and remembers them", async () => {
  using _filter = freshFilter();
  await using screen = await render(<List groups={GROUPS} />);
  await userEvent.click(screen.getByRole("button", { name: /All repositories/ }));
  await expect.element(page.getByRole("menuitemcheckbox", { name: "acme/api 2" })).toBeVisible();
  await expect.element(page.getByRole("menuitemcheckbox", { name: "acme/infra 1" })).toBeVisible();

  await userEvent.click(page.getByRole("menuitemcheckbox", { name: "acme/api 2" }));
  await userEvent.click(page.getByRole("menuitemcheckbox", { name: "acme/infra 1" }));
  await userEvent.keyboard("{Escape}");

  await expect.element(screen.getByText("PR 1")).toBeVisible();
  await expect.element(screen.getByText("PR 4")).toBeVisible();
  await expect.element(screen.getByText("PR 2")).not.toBeInTheDocument();
  await expect.element(screen.getByRole("button", { name: /2 repositories/ })).toBeVisible();
  expect(JSON.parse(localStorage.getItem("helios.pullRequests.repositories.v1")!)).toEqual([
    "acme/api",
    "acme/infra",
  ]);
});

it("says when the picked repositories have nothing, with one click to clear", async () => {
  using _filter = freshFilter(["acme/gone"]);
  await using screen = await render(<List groups={GROUPS} />);
  await expect.element(screen.getByText("No pull requests in this repository")).toBeVisible();

  await userEvent.click(screen.getByRole("button", { name: "Clear repository filter" }));
  await expect.element(screen.getByText("PR 2")).toBeVisible();
});
