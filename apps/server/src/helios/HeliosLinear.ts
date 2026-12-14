import type {
  HeliosTicket,
  HeliosTicketPrioritiesResult,
  HeliosTicketResult,
} from "@t3tools/contracts";
import { LINEAR_KIND } from "@t3tools/issue-tracker-linear/shared/issueUrl";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import {
  decodeIssueTrackerCredential,
  issueTrackerSecretName,
} from "../issue/IssueTrackerHostLive.ts";

const API_URL = "https://api.linear.app/graphql";
const QUERY = `query HeliosTicket($id: String!) {
  issue(id: $id) {
    identifier title url updatedAt dueDate
    state { name type color }
    assignee { name }
    team { name }
    project { name }
  }
}`;

// One request for many tickets: an `or` of team key and number. A missing ticket is simply absent,
// where an aliased `issue(id:)` per ticket would fail the whole batch.
const PRIORITIES_QUERY = `query HeliosTicketPriorities($filter: IssueFilter!) {
  issues(filter: $filter, first: 100) { nodes { identifier priority } }
}`;
const PRIORITY_TTL_MS = 5 * 60_000;

const PrioritiesReply = Schema.Struct({
  data: Schema.optional(
    Schema.NullOr(
      Schema.Struct({
        issues: Schema.Struct({
          nodes: Schema.Array(
            Schema.Struct({ identifier: Schema.String, priority: Schema.Number }),
          ),
        }),
      }),
    ),
  ),
});
const decodePrioritiesReply = Schema.decodeUnknownOption(PrioritiesReply);

const Named = Schema.NullOr(Schema.Struct({ name: Schema.String }));
const Reply = Schema.Struct({
  data: Schema.optional(
    Schema.NullOr(
      Schema.Struct({
        issue: Schema.NullOr(
          Schema.Struct({
            identifier: Schema.String,
            title: Schema.String,
            url: Schema.String,
            updatedAt: Schema.String,
            dueDate: Schema.NullOr(Schema.String),
            state: Schema.NullOr(
              Schema.Struct({ name: Schema.String, type: Schema.String, color: Schema.String }),
            ),
            assignee: Named,
            team: Named,
            project: Named,
          }),
        ),
      }),
    ),
  ),
  errors: Schema.optional(Schema.Array(Schema.Struct({ message: Schema.String }))),
});
const decodeReply = Schema.decodeUnknownOption(Reply);

type Lookup =
  | { readonly status: "found"; readonly ticket: HeliosTicket }
  | { readonly status: "not-found" }
  | { readonly status: "failed"; readonly reason: string };

export class HeliosLinear extends Context.Service<
  HeliosLinear,
  {
    /** A Linear issue for its hover card, read with the key saved under Settings → Issue trackers. */
    readonly ticket: (id: string) => Effect.Effect<HeliosTicketResult>;
    /** Linear priorities by ticket id, cached for a few minutes; tickets Linear lacks are left out. */
    readonly priorities: (
      ids: ReadonlyArray<string>,
    ) => Effect.Effect<HeliosTicketPrioritiesResult>;
  }
>()("t3/helios/HeliosLinear") {}

const make = Effect.gen(function* () {
  const secrets = yield* ServerSecretStore.ServerSecretStore;
  const http = yield* HttpClient.HttpClient;

  // The first Linear account saved under Settings → Issue trackers.
  const token = secrets.get(issueTrackerSecretName(LINEAR_KIND, null)).pipe(
    Effect.map(Option.map((bytes) => decodeIssueTrackerCredential(bytes).token)),
    Effect.orElseSucceed(() => Option.none<string>()),
  );

  const lookup = (token: string, id: string): Effect.Effect<Lookup> =>
    http
      .execute(
        HttpClientRequest.post(API_URL).pipe(
          HttpClientRequest.setHeader("authorization", token),
          HttpClientRequest.bodyJsonUnsafe({ query: QUERY, variables: { id } }),
        ),
      )
      .pipe(
        // A redirect could carry the key to another origin.
        Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" }),
        Effect.provideService(HttpClient.TracerPropagationEnabled, false),
        Effect.flatMap((response) =>
          response.json.pipe(
            Effect.orElseSucceed((): unknown => undefined),
            Effect.map((body): Lookup => {
              if (response.status === 401 || response.status === 403)
                return { status: "failed", reason: "Linear refused the saved API key." };
              const reply = decodeReply(body);
              const issue = Option.isSome(reply) ? reply.value.data?.issue : undefined;
              if (issue) {
                return {
                  status: "found",
                  ticket: {
                    id: issue.identifier,
                    title: issue.title,
                    url: issue.url,
                    state: issue.state,
                    assignee: issue.assignee?.name ?? null,
                    team: issue.team?.name ?? null,
                    project: issue.project?.name ?? null,
                    updatedAt: issue.updatedAt,
                    dueDate: issue.dueDate,
                  },
                };
              }
              const message = Option.isSome(reply) ? reply.value.errors?.[0]?.message : undefined;
              if (response.status < 300 && (issue === null || /not found/i.test(message ?? "")))
                return { status: "not-found" };
              return {
                status: "failed",
                reason: message ?? `Linear answered with HTTP ${response.status}.`,
              };
            }),
          ),
        ),
        Effect.orElseSucceed((): Lookup => ({
          status: "failed",
          reason: "Couldn't reach Linear.",
        })),
      );

  const ticket = Effect.fn("HeliosLinear.ticket")(function* (id: string) {
    const key = yield* token;
    if (Option.isNone(key)) return { status: "not-connected" } as const;
    return yield* lookup(key.value, id);
  });

  // Ticket id → its priority (null when Linear has no such ticket) and when it was read.
  const priorityCache = new Map<
    string,
    { readonly priority: number | null; readonly at: number }
  >();

  const fetchPriorities = (token: string, ids: ReadonlyArray<string>) => {
    const or = ids.flatMap((id) => {
      const match = /^([A-Z][A-Z0-9]*)-(\d+)$/.exec(id);
      return match === null
        ? []
        : [{ team: { key: { eq: match[1] } }, number: { eq: Number(match[2]) } }];
    });
    return http
      .execute(
        HttpClientRequest.post(API_URL).pipe(
          HttpClientRequest.setHeader("authorization", token),
          HttpClientRequest.bodyJsonUnsafe({
            query: PRIORITIES_QUERY,
            variables: { filter: { or } },
          }),
        ),
      )
      .pipe(
        Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" }),
        Effect.provideService(HttpClient.TracerPropagationEnabled, false),
        Effect.flatMap((response) => response.json),
        Effect.map((body) =>
          Option.match(decodePrioritiesReply(body), {
            onNone: () => null,
            onSome: (reply) => reply.data?.issues.nodes ?? null,
          }),
        ),
        Effect.orElseSucceed(() => null),
      );
  };

  const priorities = Effect.fn("HeliosLinear.priorities")(function* (ids: ReadonlyArray<string>) {
    const now = yield* Clock.currentTimeMillis;
    const stale = ids.filter((id) => {
      const cached = priorityCache.get(id);
      return cached === undefined || now - cached.at > PRIORITY_TTL_MS;
    });
    if (stale.length > 0) {
      const key = yield* token;
      const nodes = Option.isNone(key) ? null : yield* fetchPriorities(key.value, stale);
      // A failed read keeps what was cached, so a Linear hiccup does not blank the icons.
      if (nodes !== null) {
        const found = new Map(nodes.map((node) => [node.identifier, node.priority]));
        for (const id of stale) priorityCache.set(id, { priority: found.get(id) ?? null, at: now });
      }
    }
    const result: Record<string, number> = {};
    for (const id of ids) {
      const priority = priorityCache.get(id)?.priority;
      if (priority !== undefined && priority !== null) result[id] = priority;
    }
    return { priorities: result };
  });

  return HeliosLinear.of({ ticket, priorities });
});

export const layer = Layer.effect(HeliosLinear, make);
