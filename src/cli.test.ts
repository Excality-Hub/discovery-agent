import { test } from "node:test";
import assert from "node:assert/strict";

import { isAuthError, parseRunArgs } from "./cli.js";

test("parseRunArgs parses a bare repo path with yes defaulting to false", () => {
  assert.deepEqual(parseRunArgs(["./my-repo"]), { repoPath: "./my-repo", yes: false });
});

test("parseRunArgs detects a trailing --yes flag", () => {
  assert.deepEqual(parseRunArgs(["./my-repo", "--yes"]), { repoPath: "./my-repo", yes: true });
});

test("parseRunArgs throws a usage error when no repo path is given", () => {
  assert.throws(() => parseRunArgs([]), /usage: discovery-agent run/);
});

test("parseRunArgs throws a usage error when the first argument is a flag", () => {
  assert.throws(() => parseRunArgs(["--yes"]), /usage: discovery-agent run/);
});

test("isAuthError recognizes an SDK authentication_failed result embedded in an error message", () => {
  const err = new Error(
    `investigation 'boundary' failed: ${JSON.stringify({
      type: "result",
      subtype: "error_during_execution",
      errors: ["authentication_failed"],
    })}`,
  );
  assert.equal(isAuthError(err), true);
});

test("isAuthError recognizes a missing ANTHROPIC_API_KEY message", () => {
  assert.equal(isAuthError(new Error("ANTHROPIC_API_KEY environment variable is required")), true);
});

test("isAuthError returns false for unrelated errors", () => {
  assert.equal(isAuthError(new Error("investigation 'boundary' produced no result")), false);
});

test("isAuthError handles non-Error thrown values by stringifying them", () => {
  assert.equal(isAuthError("authentication_failed"), true);
});
