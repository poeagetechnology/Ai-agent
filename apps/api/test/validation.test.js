const test = require("node:test");
const assert = require("node:assert/strict");
const { isIndianPhone, normalizeOptionalText } = require("../lib/validation");

test("accepts Indian E.164 mobile numbers and rejects malformed numbers", () => {
  assert.equal(isIndianPhone("+919876543210"), true);
  assert.equal(isIndianPhone("9876543210"), false);
  assert.equal(isIndianPhone("+911234567890"), false);
  assert.equal(isIndianPhone("+1 415 555 0100"), false);
});

test("normalizes optional text and enforces field limits", () => {
  assert.equal(normalizeOptionalText("  Tamil Nadu  "), "Tamil Nadu");
  assert.equal(normalizeOptionalText("   "), null);
  assert.throws(() => normalizeOptionalText("x".repeat(4), 3), RangeError);
});
