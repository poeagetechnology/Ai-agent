const test = require("node:test");
const assert = require("node:assert/strict");
const { isIndianPhone, normalizeOptionalText, toIndianE164 } = require("../lib/validation");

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

test("converts provider phone formats to E.164", () => {
  for (const value of ["+919876543210", "919876543210", "09876543210", "9876543210"]) {
    assert.equal(toIndianE164(value), "+919876543210");
  }
  assert.equal(toIndianE164("+14155550100"), null);
  assert.equal(toIndianE164(undefined), null);
});
