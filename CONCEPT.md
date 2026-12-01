# Concept

This document defines the current product concept and boundaries for OpenCode SimpleX Bot.

## Vision

OpenCode SimpleX Bot is designed as a **single OpenCode CLI window in a private SimpleX chat**.

The goal is to provide a simple, reliable, mobile-friendly way to run and monitor OpenCode workflows from your phone while keeping behavior predictable and the connection private: no account, no phone number, no bot platform, end-to-end encryption, and optionally Tor all the way.

## Core Concept

- The bot talks to exactly one owner, paired once through a one-time SimpleX invitation.
- The bot favors a single active interaction context for reliable flows.
- Choices are tappable commands in the message text; the persistent status controls live in the bot's command menu.
- Privacy is a default, not an option: an encrypted database, a short bot-side history, no third-party speech services, and an onion mode that fails closed.

## Non-Goals (for now)

The following are intentionally out of scope at this stage:

- Group-first usage model
- Parallel multi-session operation across multiple chats
- Multi-user access model
- A public bot address

## Why This Direction

This direction is intentional and practical:

- It keeps behavior predictable and easier to stabilize.
- It reduces race conditions in interactive flows (questions, permissions, confirmations).
- It preserves the main UX pattern of the Telegram version it was forked from (status controls plus a compact command surface).
- It keeps the attack surface small: one paired contact, no inbound ports, no account to take over.

## Current Priorities

- Keep the bot stable and behavior predictable in daily use
- Keep onion mode leak-free
- Expand functionality within the current concept boundaries
- Improve test coverage and maintainability for safe iteration

## Change Policy

If a proposal changes this concept (for example, multiple users or a public address), discuss it first and wait for maintainer alignment before implementation.

## Revisit Conditions

This concept can be revisited later after major stability, test, and architecture milestones are completed.
