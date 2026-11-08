---
name: playtest
description: Run the game in a real browser via Playwright, play a scripted scenario, capture screenshots, and report console errors and FPS. Use before declaring any feature done.
---
1. Start `npm run dev` if it is not already running (default http://localhost:5173).
2. Open the game with Playwright MCP at a scenario URL with the debug overlay on, e.g. `/?scenario=drive-test&debug=1&autostart=1`.
   Scenarios: `drive-test`, `shoot-test`, `chase-test`, `night`, `rain`.
3. Run the scenario steps and take a screenshot after each one. In dev builds `window.__game` exposes the game for scripted input (`__game.input.simulate('forward')`, `__game.input.release(...)`). Automated tabs throttle requestAnimationFrame, so advance time deterministically with `__game.step(seconds)` instead of waiting.
4. Collect console errors and warnings.
5. Read FPS from the debug overlay (`#debug-fps`) over 10 seconds.
6. Report pass/fail, screenshots, errors and FPS. Do not mark a feature done while any error is present.
