# Current Context Optimization Implementation Plan

> **For Codex:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Close the remaining validation and reliability gaps identified after the vehicle/route specification and automated release-gate work.

**Architecture:** Keep the existing production model and static deployment scope. First diagnose the freight UI timeout using the shared CI browser settings; if a real race or missing readiness condition is found, add a focused regression test before the smallest fix. Then run the existing motion and environment contracts, add only missing coverage or fixes that are reproducible, and record simulated mobile performance separately from real-device evidence. Remote GitHub Actions and real-device measurements remain external verification steps unless credentials/device access are available.

**Tech Stack:** Python unittest/Playwright, Node built-in test runner, matching Playwright Chromium for geometry/visual checks, branded Chrome Stable for MP4 release acceptance, SwiftShader, GitHub CLI for the authorized feature-branch/PR publication.

---

### Task 1: Reproduce and diagnose freight UI timeout

**Files:**
- Inspect: `tests/freight_test.py`
- Inspect: `tests/motion_contract.py`, `tests/freight_regression.py`, `src/freight.js`, `src/app.js`
- Test/modify only if a reproducible code or test defect is found.

**Steps:**
1. Run the freight end-to-end test with `CI=true` and Chrome Stable so the shared 30-second actionability timeout is active.
2. Capture the exact failing selector, `viewer.inspect()` state, button bounding box, disabled state, and relevant readiness state if it fails.
3. Compare the failing interaction with the passing release and yard-demo flows.
4. If the failure is caused by a production state/readiness defect, write a focused failing regression test first.
5. Implement the smallest fix and rerun the focused test, then the freight regression and full Python unit suite.
6. If the failure is environmental or already resolved by the CI timeout, document it and make no unnecessary feature change.

### Task 2: Complete motion and environment acceptance

**Files:**
- Inspect/run: `tests/motion_contract.py`
- Inspect/run: `tests/environment_visual_test.py`
- Inspect/run: `tests/road_test.py`, `tests/hangar_workshop_test.py`, `tests/freight_test.py`
- Modify only when a reproducible, in-scope defect is proven.

**Steps:**
1. Run all deterministic motion sections and the real desktop/mobile UI section with CI browser settings. Use matching Chromium for geometry and explicit branded Chrome for MP4 playback.
2. Run the environment visual contract with the same browser settings, and use a real emulated touch context for the mobile section.
3. Run the road, workshop, freight, and freight-geometry checks serially to avoid renderer contention.
4. Classify every failure as code defect, test/environment defect, or unavailable external evidence.
5. Add regression tests before fixing any reproducible code defect.
6. Preserve visual/performance benchmark scope; do not weaken thresholds to force a pass.

### Task 3: Establish simulated mobile performance evidence

**Files:**
- Run: `tests/mobile_frame_benchmark.py`
- Run: `tests/device_benchmark_check.py`
- Inspect: `README.md` performance and verification-boundary sections.
- Modify documentation only to record reproducible local evidence and its limits.

**Steps:**
1. Run `mobile_frame_benchmark.py` with the CI browser and a short, reproducible round count.
2. Run `device_benchmark_check.py` to verify benchmark UI, interruption, three-round sampling, and JSON export.
3. Save only required reports in the session scratch directory; do not add generated artifacts to the repository.
4. Report simulated desktop/mobile evidence separately from real-device performance.
5. Keep the real-device baseline explicitly pending until a target phone and browser are available.

### Task 4: Verify remote gate readiness and final state

**Files:**
- Inspect: `.github/workflows/quality-gate.yml`
- Inspect/publish: feature branch, PR, and hosted quality-gate status through `gh` after local verification.
- Modify only workflow/docs when a concrete runner incompatibility is found.

**Steps:**
1. Confirm whether the workflow exists remotely; do not claim a hosted run while changes remain uncommitted.
2. Validate workflow YAML and run all locally supported commands.
3. Confirm the main workspace is clean and unrelated user changes are preserved.
4. After the user's authorization and passing local checks, commit and publish only `feature/vehicle-route-spec`, create a PR, and observe hosted CI. Never merge main or change deployment/branch protection.

## Execution evidence (2026-12-15)

- [x] Freight: paused free-mode guidance reproduced RED and corrected without weakening coupling/interlock assertions. Matching Chromium passed full re-coupling E2E and geometry identity/envelope regressions; branded Chrome's earlier stability timeout is not claimed as a fully diagnosed browser defect.
- [x] Input helper: condition-wait tests first failed on missing `until`, then passed after bounded waits and guaranteed key release. Legacy delay and unexpected-error cleanup remain covered.
- [x] Follow/layout: desktop W and follow-on fixed by production-state waits; follow-off remained a real failure. Resize logging proved the inspector row changed the canvas from 525.40625 to 569.40625px while moving. Preserving target on resize and reserving the closed 44px inspector slot fixed this. Added layout assertion failed before the slot and passed afterward.
- [x] Motion: rig/gait/gestures/transitions passed in the earlier complete run; the UI section was rerun after fixes and passed desktop plus emulated touch. SwiftShader reached progress 0.92857 at the original 14-second transform limit, then passed with the existing explicit `MOTION_TRANSFORM_TIMEOUT=30` override. All position/angle/framing thresholds are unchanged.
- [x] Environment: full rendered contract passed, including 168.9m travel/return, parallax, turning/reverse, fixed follow-off backdrop, floor continuity, column/roof clearance, unfogged subject, and mobile low view. Road/wiper and workshop contracts passed serially.
- [x] Simulated touch benchmark: CPU 1x/4x, two rounds each, 390x844, DPR 3 (render cap 1.6), SwiftShader. The initial 4.5-second walk had only 11 samples and failed. Added tested `--seconds` support; 15-second runs retained the >=20 interval requirement and passed with 20–49 intervals. P95 interval ranges: 1x fold 550–1199.9ms, walk 350–483.2ms, drive 333.3–566.6ms; 4x fold 500–1333.3ms, walk 449.9–699.9ms, drive 516.6–1016.6ms. These are not phone/GPU/thermal claims. Raw reports stay in session scratch.
- [x] Device benchmark workflow: interruption, production sampling, three rounds of fold/walk-turn/convoy, and desktop-labelled JSON export passed.
- [x] Final local gate: Python 27 tests, Node 22 tests, freight regression/E2E, complete branded-Chrome static release acceptance, actionlint 1.7.7, YAML parsing, and `git diff --check` passed. Release deployment digest: `6e55ca954bc3f96977f21b8b92cf83e54851b24bffce22b9d9afdd8c50d13528`.
- [x] One bounded static review found no important correctness defects; it did not run tests or provide device evidence.
- [x] Hosted gate: implementation commit `add361facfba69dee5f7caf0ad22dd188502e99a` published with exact local/remote tree and commit identity; [PR #1](https://github.com/Zhaojjjjjj/three-home/pull/1) remains open and unmerged. [Quality gate run 49482517237](https://github.com/Zhaojjjjjj/three-home/actions/runs/49482517237) passed on Ubuntu in 3m4s: Python 27 tests, Node 22 tests, and complete Chrome MP4/static release acceptance. Hosted deployment digest matches the local digest above. Normal Git HTTPS remains unavailable, so publication used authenticated Git Data API without rewriting refs; main/deployment/branch protection/global proxy were unchanged.
- [ ] Real-device baseline: explicitly deferred by user; requires the target phone/browser and cannot be replaced by the simulated results.
