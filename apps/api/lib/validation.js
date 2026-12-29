const PHONE_PATTERN = /^\+91[6-9]\d{9}$/;

function isIndianPhone(value) {
  return typeof value === "string" && PHONE_PATTERN.test(value);
}

// Telephony providers send Indian numbers as +91..., 91..., 0... or bare 10 digits.
function toIndianE164(value) {
  if (typeof value !== "string") return null;
  const match = value.replace(/[\s-]/g, "").match(/^(?:\+?91|0)?([6-9]\d{9})$/);
  return match ? `+91${match[1]}` : null;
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

module.exports = { isIndianPhone, toIndianE164, normalizeOptionalText };
