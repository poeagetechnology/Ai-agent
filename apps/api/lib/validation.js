const PHONE_PATTERN = /^\+91[6-9]\d{9}$/;

function isIndianPhone(value) {
  return typeof value === "string" && PHONE_PATTERN.test(value);
}

function normalizeOptionalText(value, maxLength = 500) {
  if (value === undefined || value === null || value === "") {
    return null;
  }
  if (typeof value !== "string") {
    throw new TypeError("Expected text");
  }
  const normalized = value.trim();
  if (normalized.length > maxLength) {
    throw new RangeError(`Text must be ${maxLength} characters or fewer`);
  }
  return normalized || null;
}

module.exports = { isIndianPhone, normalizeOptionalText };
