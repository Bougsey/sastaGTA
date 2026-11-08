---
name: wanted-system
description: Modify the wanted-level logic: crime events, star escalation, decay, and police response. Use when touching police or crime behavior.
---
1. Crime events (shooting, vehicle hit, property damage) add heat via `src/ai/wanted.ts`. Keep it pure and testable.
2. Stars run 0–5 and decay only after the player has been out of police sight for N seconds (`escapeTime(stars)`).
3. Police spawn tiers scale with stars through `policeBudget(stars)`. `src/ai/Police.ts` must never spawn above that budget.
4. Write unit tests for escalation and decay in `tests/wanted.test.ts` before wiring anything into the world.
