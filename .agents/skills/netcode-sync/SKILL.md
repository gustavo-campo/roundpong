---
name: netcode-sync
description: Skills to make RoundPong feel smooth under latency: local paddle prediction, interpolation of the ball and other paddles, and server reconciliation.
---

# Sync and netcode (RoundPong)

## When to use this skill
- When your paddle reacts late because of latency.
- When the ball or other players' paddles look jumpy.

## Knowledge you need
- **Client-side prediction**: your paddle moves at once when you press Up or Down. The server confirms or corrects later.
- **Reconciliation**: when the server correction arrives, the client returns to the official state and re-applies pending inputs.
- **Interpolation**: the ball and other paddles are drawn smoothly between two server updates.
- **Fixed time step and ticks**: every input carries a tick number to order events.
- **Timestamp**: measure real round-trip latency and show it in debug mode.
- **Pong is simple**: predicting your own paddle and interpolating the rest is usually enough. You do not need hit compensation.

## Practical rules
- Prediction is visual only: the server always decides bounces, points and sets.
- The ball can be predicted with the same shared simulation (skill `game-simulation`).
- Test with simulated latency (50, 100 and 300 ms) in every group split.
- In 1v3, the lone player has one paddle (full height); latency affects them like 1v1.

## Checklist
- [ ] Your paddle reacts at once.
- [ ] The ball and other paddles move smoothly.
- [ ] Server corrections cause no visible jumps.
