# Astra vision: one record of work

Not scheduled. This is where Astra could go after Today and the Daily Brief ship ([`ROADMAP.md`](../ROADMAP.md)). Pick items up as roadmap increments only when a concrete need shows up.

## Work that survives chat

Extend the existing task stores (`connected.py` tasks and the `chat.py` checkpoints) into one profile-scoped work record, rather than adding a third. The record holds the objective, constraints, success checks, project, parent, attempts, blockers and links to sessions, evidence and decisions.

- Simple questions stay conversations. Create a record when work is delegated, scheduled, explicitly tracked or expected to produce a deliverable.
- Keep "the attempt finished" separate from "the outcome was delivered": a PR can be ready without being merged, and a merge can exist without a deployment.
- Show the requested stopping point throughout. Changing the scope never quietly expands what the agent is allowed to do.
- Reconnect by event cursor. Cancel and resume target a specific attempt. Before retrying something irreversible, check what actually happened.
- The transcript explains the work; it is not the status database.

## Project memory that can be corrected

Each project has an objective, current state, decisions with their reasons and outstanding work. Use OpenViking for retrieval and the wiki and skills for maintained knowledge. Show which context informed a recommendation and let the user correct or exclude it. Never promote guesses or raw conversations into memory.

Records stay independent of the model provider. Reading Today and reviewing evidence must work with no provider available.

## Proactive work without constant interruptions

| Domain | First loop | Proof it finished |
| --- | --- | --- |
| Development | Plan → change → tests → review → separately approved release | Diff, CI result, running version |
| Infrastructure | Symptom → reproduce → diagnose → fix within policy or escalate | A check from the user's side, not just a green controller |
| Research | Brief item → investigation → cited report | Versioned report with sources and open questions |
| Planning | Due work → prioritise → schedule or complete | OpenTodo read-back |

Every automation has an owner, trigger, allowed actions, limits and a stop control. Start with observing only. Spending, security exposure, deletion and out-of-scope changes always need a decision. A notification click or an old approval is never consent.
