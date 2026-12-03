import type { HeliosTicket, HeliosTicketResult } from "@t3tools/contracts";
import { LINEAR_KIND } from "@t3tools/issue-tracker-linear/shared/issueUrl";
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

  return HeliosLinear.of({ ticket });
});

export const layer = Layer.effect(HeliosLinear, make);
