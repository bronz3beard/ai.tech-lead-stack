# Event contract v1

This site shows how a tool is used: how often, by whom, how long it takes, what
fails and what it costs. A tool reports that by sending one **event** each time
something happens, such as a report being generated. This page describes the
event and how to send it.

> The contract comes first. The endpoint below, and tokens that belong to a
> source, arrive in a later release of the site. Until then, use this page to
> build and check your events.

## Send an event

Send one event per request, as JSON:

```http
POST /api/v1/events
Authorization: Bearer <token>
Content-Type: application/json
```

The token is an API token from the site's Settings page. It must be allowed to
send usage events, and it must belong to a **source**: the tool the events are
about, as registered on this site. Being signed in to the site in a browser is
not enough.

To check a token without storing anything, send `GET /api/v1/events` with the
same `Authorization` header. It answers 204 when the token can send events.

## Examples

The smallest valid event:

```json
{
  "eventId": "0b8e6f9e-6a4b-4c1e-9a43-3f0c1d2e4b5a",
  "name": "weekly-report",
  "category": "reporting",
  "startedBy": "person",
  "status": "ok"
}
```

An event with every field. Change `occurredAt` before you send it, because an
old time is refused:

```json
{
  "eventId": "7c1f2a34-98de-4b7a-8f21-5d6e7f8a9b0c",
  "occurredAt": "2027-01-15T09:30:00Z",
  "name": "weekly-report",
  "category": "reporting",
  "startedBy": "agent",
  "project": "website",
  "session": "run-42",
  "status": "error",
  "error": "The report service timed out.",
  "durationMs": 4200,
  "model": "example-model",
  "provider": "example-provider",
  "usage": {
    "inputTokens": 1200,
    "outputTokens": 300,
    "cacheReadTokens": 800,
    "cacheWriteTokens": 0,
    "reasoningTokens": 50,
    "fromProvider": true
  },
  "costUsd": 0.0123,
  "costIsEstimate": false,
  "environment": "production",
  "labels": {
    "pack": "finance",
    "category": "monthly",
    "region": "eu"
  }
}
```

## Fields

A field that is not listed here is refused, so a typo is reported instead of
losing data. Leave an optional field out when you have no value; `null` is
refused.

Text may hold any characters except two that the site cannot store: NUL
(`\u0000`), and half of an emoji, which cutting text at a fixed length can leave
behind.

### Required

| Field       | Value                             | Meaning                                                                                |
| ----------- | --------------------------------- | -------------------------------------------------------------------------------------- |
| `eventId`   | UUID                              | Your id for this event. Send the same id when you retry, and the event is stored once. |
| `name`      | 1-120 characters                  | What was used.                                                                         |
| `category`  | 1-40 of `a-z`, `0-9`, `_` `.` `-` | The kind of event, in your own words.                                                  |
| `startedBy` | `person`, `agent` or `unverified` | Who started it. Use `unverified` when you were told it was a person but cannot check.  |
| `status`    | `ok` or `error`                   | How it ended.                                                                          |

### Optional

| Field            | Value                                   | Meaning                                                                                                               |
| ---------------- | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `occurredAt`     | ISO 8601 date and time with a time zone | When it happened. At most 7 days ago and at most 5 minutes ahead, both included. Left out: when the site receives it. |
| `project`        | 1-200 characters                        | The project it was used in. See [What the site adds](#what-the-site-adds).                                            |
| `session`        | 1-200 characters                        | Your id for the run or conversation, to group events.                                                                 |
| `error`          | up to 2000 characters                   | What went wrong. Do not put secrets or personal data in it.                                                           |
| `durationMs`     | whole number, 0-86400000 (24 hours)     | How long it took, in milliseconds.                                                                                    |
| `model`          | 1-120 characters                        | The AI model used.                                                                                                    |
| `provider`       | 1-120 characters                        | The company or service that ran the model.                                                                            |
| `usage`          | object, see below                       | Token counts of the model call.                                                                                       |
| `costUsd`        | number, 0-1000                          | The cost in US dollars.                                                                                               |
| `costIsEstimate` | `true` or `false`                       | `false` when the cost is the billed amount. Left out: `true`.                                                         |
| `environment`    | 1-40 of `a-z`, `0-9`, `_` `.` `-`       | Where it ran. The metrics pages count only `production`, so use another value for tests. Left out: `production`.      |
| `labels`         | object, see below                       | Your own details, to break the numbers down by.                                                                       |

### `usage`

Every field is optional. Each count is a whole number from 0 to 100000000.

| Field              | Meaning                                                                                           |
| ------------------ | ------------------------------------------------------------------------------------------------- |
| `inputTokens`      | Tokens sent to the model.                                                                         |
| `outputTokens`     | Tokens the model wrote.                                                                           |
| `cacheReadTokens`  | Tokens read from the provider's cache.                                                            |
| `cacheWriteTokens` | Tokens written to the provider's cache.                                                           |
| `reasoningTokens`  | Tokens the model used to reason.                                                                  |
| `fromProvider`     | `true` when the provider reported the counts, `false` when you estimated them. Left out: `false`. |

### `labels`

Up to 12 labels. A key is 1-40 of `a-z`, `0-9` and `_`. A value is text of 1-120
characters. Any key that fits is accepted. Two are well known, so use them for
these meanings:

| Label      | Meaning                                                     |
| ---------- | ----------------------------------------------------------- |
| `pack`     | The bundle or edition that the thing in `name` ships in.    |
| `category` | The group that the thing in `name` belongs to in your tool. |

The `category` label is not the `category` field. The field is required and says
what kind of event this is. The label is optional and says which group the thing
that was used belongs to. In the full example, the event is about `reporting`,
and `weekly-report` is in the tool's `monthly` group.

## What the site adds

You cannot send these; the site sets them:

- **Source, user and token** come from the token in the request.
- **Received time** is the site's clock when the event arrives.
- **Project** is matched, ignoring upper and lower case, against the projects
  the token's user can access. Any other name is kept apart as a claimed project
  and is not counted for a real one. Without `project`, the event has no
  project.

`startedBy`, the token counts and the cost are stored as you report them. The
site does not check them.

## Responses

| Status | When                                                                                                | What to do                                         |
| ------ | --------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| 201    | The event is new and stored.                                                                        | Nothing.                                           |
| 200    | This token already sent an event with this `eventId`.                                               | Nothing. The first one is kept.                    |
| 400    | The body is not valid, or `occurredAt` is out of range.                                             | Fix the event. The same body will fail again.      |
| 401    | There is no valid token.                                                                            | Check the `Authorization` header and the token.    |
| 403    | The token may not send events or has no source, or the request used a browser sign-in and no token. | Use a token that may send events and has a source. |
| 429    | The token sent too many requests.                                                                   | Wait for the seconds in `Retry-After`, then retry. |
| 503    | The event could not be stored.                                                                      | Retry later with the same `eventId`.               |

## Check events in your own code

[`event-contract-v1.schema.json`](event-contract-v1.schema.json) is the same
contract as a JSON Schema (draft 2020-12). It covers everything above except two
rules it cannot state well: the time range of `occurredAt`, and the characters
that text may not hold. An event that breaks one of those passes the schema and
still gets a 400.
