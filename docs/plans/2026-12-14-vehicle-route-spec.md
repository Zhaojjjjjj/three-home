# Vehicle and Route Spec Implementation Plan

> **For Codex:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Define trailer construction dimensions and explicit collision/docking clearance in one source, while preserving existing delivery behavior.

**Architecture:** Add a small geometry-spec module containing the shared tractor metadata, trailer construction reference dimensions, and named front/rear/side clearances. Derive the existing scenario trailer envelope from those values; use the same construction references in `freight.js`. Keep route-specific bay dimensions and acceptance thresholds in `scenarios.js`. Test both derivation and compatibility with current numerical behavior.

**Tech Stack:** Native JavaScript ES modules, Node built-in test runner, existing browser acceptance tests.

---

### Task 1: Specify envelope compatibility

**Files:**
- Test: `tests/experience_test.mjs`

**Steps:**
1. Add assertions that the trailer envelope is derived from the exported geometry and named clearance values.
2. Assert current envelope compatibility: half-width `0.705`, rear `-5.305`, front `0.251`.
3. Run the test and confirm it fails because the shared spec exports do not exist yet.

### Task 2: Centralize the shared dimensions

**Files:**
- Create: `src/vehicle-specs.js`
- Modify: `src/scenarios.js`
- Modify: `src/freight.js`
- Test: `tests/experience_test.mjs`

**Steps:**
1. Export frozen tractor metadata, cargo construction reference dimensions, explicit envelope clearances, and a derived envelope.
2. Preserve `tractor` and `trailer` exports from `scenarios.js` for existing callers; derive `trailer` from the shared specification.
3. Replace duplicated cargo construction constants in `freight.js` with imported dimensions.
4. Run the unit/state-machine tests and relevant browser geometry/delivery tests.
5. Inspect the diff and ensure no unrelated files changed.

### Task 3: Document the rule

**Files:**
- Modify: `README.md`

Document that cargo construction dimensions and conservative docking/collision envelope are distinct, and that the added clearance is intentional. Keep existing setup and supported behavior unchanged.

**Verification:** Run `tests/experience_test.mjs`, `tests/experience_ui_test.py`, `tests/freight_test.py`, and the release check if local browser dependencies are available.
