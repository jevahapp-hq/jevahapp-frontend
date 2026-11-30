import assert from "node:assert/strict";
import test from "node:test";
import {
  authErrorMessage,
  clearPendingSignup,
  fillVerificationBoxes,
  isAlreadyVerifiedMessage,
  isExistingAccountMessage,
  isPendingVerificationMessage,
  normalizeAuthEmail,
  normalizeVerificationCode,
  parsePendingProfile,
  resolveSignupCredentials,
  setPendingSignup,
  shouldLoginAfterVerifyFailure,
} from "./pendingSignup";

test("normalizeAuthEmail trims and lowercases", () => {
  assert.equal(normalizeAuthEmail("  Test.User@Email.COM "), "test.user@email.com");
});

test("normalizeVerificationCode trims without changing case or stripping digits", () => {
  assert.equal(normalizeVerificationCode("  aB12cD  "), "aB12cD");
});

test("fillVerificationBoxes puts a full autofill code in boxes 0-5 even from a later index", () => {
  assert.deepEqual(
    fillVerificationBoxes(["", "", "", "", "", ""], "aB12cD", 3),
    ["a", "B", "1", "2", "c", "D"]
  );
});

test("fillVerificationBoxes writes a single typed character at the focused index", () => {
  assert.deepEqual(
    fillVerificationBoxes(["a", "", "", "", "", ""], "B", 1),
    ["a", "B", "", "", "", ""]
  );
});

test("shouldLoginAfterVerifyFailure is true for 429 and already-verified messages", () => {
  assert.equal(shouldLoginAfterVerifyFailure(429, "Too many attempts"), true);
  assert.equal(shouldLoginAfterVerifyFailure(400, "Email already verified"), true);
  assert.equal(shouldLoginAfterVerifyFailure(400, "Invalid code"), false);
});

test("resolveSignupCredentials prefers stored signup over route params", () => {
  clearPendingSignup();
  setPendingSignup({
    email: "Jane@Example.com",
    password: "Secret1",
    firstName: "Jane",
    lastName: "Doe",
  });

  const resolved = resolveSignupCredentials({
    emailAddress: "other@example.com",
    password: "Wrong1",
    firstName: "Other",
    lastName: "Person",
  });

  assert.equal(resolved.email, "jane@example.com");
  assert.equal(resolved.password, "Secret1");
  assert.equal(resolved.firstName, "Jane");
  assert.equal(resolved.lastName, "Doe");
  clearPendingSignup();
});

test("parsePendingProfile keeps a saved signup email", () => {
  assert.deepEqual(
    parsePendingProfile(
      JSON.stringify({
        email: "  Jane@Example.com ",
        firstName: "Jane",
        lastName: "Doe",
      })
    ),
    { email: "jane@example.com", firstName: "Jane", lastName: "Doe" }
  );
  assert.equal(parsePendingProfile("not-json"), null);
  assert.equal(parsePendingProfile(JSON.stringify({ email: "" })), null);
});

test("existing and unverified account messages stay distinct from a verified account", () => {
  assert.equal(isExistingAccountMessage("Email already in use"), true);
  assert.equal(isExistingAccountMessage("Invalid code"), false);
  assert.equal(
    isPendingVerificationMessage("Please verify your email before signing in"),
    true
  );
  assert.equal(
    isPendingVerificationMessage("Email already verified"),
    false
  );
  assert.equal(isAlreadyVerifiedMessage("Email already been verified"), true);
  assert.equal(
    authErrorMessage({ data: { message: "Email already in use" } }),
    "Email already in use"
  );
});

test("resolveSignupCredentials falls back to route params including arrays", () => {
  clearPendingSignup();
  const resolved = resolveSignupCredentials({
    emailAddress: ["User+tag@Example.com"],
    password: ["Pass123"],
    firstName: ["Ada"],
    lastName: ["Lovelace"],
  });

  assert.equal(resolved.email, "user+tag@example.com");
  assert.equal(resolved.password, "Pass123");
  assert.equal(resolved.firstName, "Ada");
  assert.equal(resolved.lastName, "Lovelace");
});
