# Automated Release Gate Implementation Plan

> **For Codex:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Run deterministic project checks automatically for pull requests, pushes to `main`, and manual dispatch.

**Architecture:** Use one GitHub Actions workflow with pinned Python requirements, Node 22 native-module state tests, and Playwright-driven release acceptance in branded Google Chrome Stable so the real MP4 fallbacks remain decodable. Configure SwiftShader and a longer actionability timeout only in CI, keep local browser defaults unchanged, and pin the release check to 1440×900. Keep visual/performance device benchmarks out of CI.

**Tech Stack:** GitHub Actions, Node.js 22, Python 3.12, Playwright Python API, Google Chrome Stable.

---

### Task 1: Lock CI browser settings

**Files:**
- Create: `tests/ci_environment_test.py`
- Modify: `tests/motion_contract.py`
- Modify: `tests/release_check.py`

**Steps:**
1. Test that CI launch options enable software WebGL and retain `--no-sandbox`.
2. Run the test and observe the missing-flag failure.
3. Add SwiftShader arguments only when `CI=true`; preserve local browser defaults and allow an explicit browser path.
4. Use a 30-second page actionability timeout only in CI; keep the existing 6-second local timeout.
5. Set the release-check page viewport explicitly to 1440×900.
6. Run the test suite and full release check with CI browser settings.

### Task 2: Add the automated gate

**Files:**
- Create: `.github/workflows/quality-gate.yml`

**Steps:**
1. Trigger on pull requests, pushes to `main`, and workflow dispatch.
2. Install Node 22, Python 3.12, pinned Python test dependencies, and Google Chrome Stable for MP4 playback.
3. Run the documented Python unittest suite, Node experience/state tests, and `tests/release_check.py`.
4. Validate workflow syntax and run each command locally where supported.

**Scope:** Do not change branch protection settings, deployment workflow, feature code, or visual/performance benchmarks.
