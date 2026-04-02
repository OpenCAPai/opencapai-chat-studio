const crypto = require("crypto");

const IV_LENGTH = 16;
const ALGORITHM = "aes-256-cbc";

let ENCRYPTION_KEY;

if (process.env.ENCRYPTION_KEY) {
  const keyBuffer = Buffer.from(process.env.ENCRYPTION_KEY, "hex");
  if (keyBuffer.length !== 32) {
    process.stderr.write(
      `Invalid ENCRYPTION_KEY: expected 32 bytes (64 hex chars), got ${keyBuffer.length}\n`,
    );
    process.exit(1);
  }
  ENCRYPTION_KEY = keyBuffer;
} else {
  ENCRYPTION_KEY = crypto.randomBytes(32);
  process.stderr.write(
    "WARNING: ENCRYPTION_KEY not set. Using random key - encrypted data will be lost on restart.\n",
  );
}

function encrypt(text) {
  if (!text) return text;
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, ENCRYPTION_KEY, iv);
  let encrypted = cipher.update(text, "utf8", "hex");
  encrypted += cipher.final("hex");
  return iv.toString("hex") + ":" + encrypted;
}

function decrypt(text) {
  if (!text) return text;
  const parts = text.split(":");
  if (parts.length !== 2) return text;
  try {
    const iv = Buffer.from(parts[0], "hex");
    const decipher = crypto.createDecipheriv(ALGORITHM, ENCRYPTION_KEY, iv);
    let decrypted = decipher.update(parts[1], "hex", "utf8");
    decrypted += decipher.final("utf8");
    return decrypted;
  } catch {
    return text;
  }
}

function isEncrypted(text) {
  if (!text) return false;
  const parts = text.split(":");
  return parts.length === 2 && parts[0].length === IV_LENGTH * 2;
}

module.exports = { encrypt, decrypt, isEncrypted };