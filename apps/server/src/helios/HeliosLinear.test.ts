import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import { vi } from "vite-plus/test";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import { HeliosLinear, layer } from "./HeliosLinear.ts";

const secrets = (token: string | null) =>
  Layer.mock(ServerSecretStore.ServerSecretStore)({
    get: () =>
      Effect.succeed(token === null ? Option.none() : Option.some(new TextEncoder().encode(token))),
  });

const ticket = (token: string | null, upstream: typeof fetch) =>
  HeliosLinear.use((linear) => linear.ticket("ABC-12")).pipe(
    Effect.provide(layer.pipe(Layer.provide(secrets(token)), Layer.provide(FetchHttpClient.layer))),
    Effect.provideService(FetchHttpClient.Fetch, upstream),
  );

const issue = {
  identifier: "ABC-12",
  title: "Fix login",
  url: "https://linear.app/acme/issue/ABC-12/fix-login",
  updatedAt: "2026-12-01T10:00:00.000Z",
  dueDate: null,
  state: { name: "In Review", type: "started", color: "#0f783c" },
  assignee: { name: "Sam" },
  team: { name: "Platform" },
  project: null,
};

it.effect("reads the ticket with the saved Linear key, as is, and never follows a redirect", () =>
  Effect.gen(function* () {
    const upstream = vi.fn<typeof fetch>(async (url, init) => {
      expect(String(url)).toBe("https://api.linear.app/graphql");
      expect(init?.redirect).toBe("error");
      expect(new Headers(init?.headers).get("authorization")).toBe("lin_api_key");
      expect(JSON.parse(String(init?.body)).variables).toEqual({ id: "ABC-12" });
      return Response.json({ data: { issue } });
    });
    expect(yield* ticket("lin_api_key", upstream)).toEqual({
      status: "found",
      ticket: {
        id: "ABC-12",
        title: "Fix login",
        url: issue.url,
        state: issue.state,
        assignee: "Sam",
        team: "Platform",
        project: null,
        updatedAt: issue.updatedAt,
        dueDate: null,
      },
    });
  }),
);

it.effect("asks for a key before calling Linear when none is saved", () =>
  Effect.gen(function* () {
    const upstream = vi.fn<typeof fetch>();
    expect(yield* ticket(null, upstream)).toEqual({ status: "not-connected" });
    expect(upstream).not.toHaveBeenCalled();
  }),
);

it.effect("tells a missing ticket from a refused key and an unreachable Linear", () =>
  Effect.gen(function* () {
    const missing = async () =>
      Response.json({ data: { issue: null }, errors: [{ message: "Entity not found: Issue" }] });
    expect(yield* ticket("k", missing)).toEqual({ status: "not-found" });

    const refused = async () => Response.json({ errors: [{ message: "nope" }] }, { status: 401 });
    expect(yield* ticket("k", refused)).toEqual({
      status: "failed",
      reason: "Linear refused the saved API key.",
    });

    const offline = async () => {
      throw new TypeError("fetch failed");
    };
    expect(yield* ticket("k", offline)).toEqual({
      status: "failed",
      reason: "Couldn't reach Linear.",
    });
  }),
);

it.effect("reads many priorities in one request, leaves out missing tickets and caches them", () =>
  Effect.gen(function* () {
    const upstream = vi.fn<typeof fetch>(async (_url, init) => {
      expect(JSON.parse(String(init?.body)).variables).toEqual({
        filter: {
          or: [
            { team: { key: { eq: "ABC" } }, number: { eq: 12 } },
            { team: { key: { eq: "NN" } }, number: { eq: 7 } },
          ],
        },
      });
      return Response.json({
        data: { issues: { nodes: [{ identifier: "ABC-12", priority: 1 }] } },
      });
    });
    const read = HeliosLinear.use((linear) =>
      Effect.zip(linear.priorities(["ABC-12", "NN-7"]), linear.priorities(["NN-7", "ABC-12"])),
    ).pipe(
      Effect.provide(layer.pipe(Layer.provide(secrets("k")), Layer.provide(FetchHttpClient.layer))),
      Effect.provideService(FetchHttpClient.Fetch, upstream),
    );
    const [first, second] = yield* read;
    expect(first).toEqual({ priorities: { "ABC-12": 1 } });
    expect(second).toEqual({ priorities: { "ABC-12": 1 } });
    expect(upstream).toHaveBeenCalledTimes(1);
  }),
);
