"use strict";
// Log files under userData/logs (0600). Every line passes through a redactor that
// removes the known secrets verbatim (Gateway token, setup token) plus generic
// secret shapes, so a token can never land in a log even if a child prints it.
const fs = require("node:fs");
const path = require("node:path");

const MAX_BYTES = 5 * 1024 * 1024;

const GENERIC = [
  [/-----BEGIN [A-Z ]+-----[\s\S]*?-----END [A-Z ]+-----/g, "[REDACTED_PEM]"],
  [/\b(Bearer)\s+[A-Za-z0-9._~+/=-]{8,}/gi, "$1 [REDACTED]"],
  [/("?(?:token|password|secret|apiKey|api_key|authorization)"?\s*[:=]\s*)"[^"]{6,}"/gi, '$1"[REDACTED]"'],
  [/([?&](?:token|password)=)[^&\s"']+/gi, "$1[REDACTED]"],
  [/\b[a-f0-9]{64}\b/gi, "[REDACTED_HEX]"],
  [/\bsk-[A-Za-z0-9_-]{16,}\b/g, "[REDACTED_KEY]"],
];

function createRedactor() {
  const literals = new Set();
  return {
    /** Registers a secret value that must never appear in logs. */
    addSecret(value) {
      if (typeof value === "string" && value.trim().length >= 8) literals.add(value.trim());
    },
    redact(text) {
      let out = String(text);
      for (const s of literals) out = out.split(s).join("[REDACTED]");
      for (const [re, rep] of GENERIC) out = out.replace(re, rep);
      return out;
    },
  };
}

function rotateIfLarge(file) {
  try {
    if (fs.statSync(file).size > MAX_BYTES) fs.renameSync(file, `${file}.1`);
  } catch {
    /* missing file */
  }
}

class LogFile {
  constructor(dir, name, redactor) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    this.file = path.join(dir, `${name}.log`);
    rotateIfLarge(this.file);
    this.redactor = redactor;
    this.fd = fs.openSync(this.file, "a", 0o600);
    try {
      fs.chmodSync(this.file, 0o600);
    } catch {
      /* non-POSIX */
    }
    this.partial = "";
  }

  line(text) {
    if (this.fd === null) return;
    const stamp = new Date().toISOString();
    for (const l of String(text).split(/\r?\n/)) {
      if (l.length) fs.writeSync(this.fd, `${stamp} ${this.redactor.redact(l)}\n`);
    }
  }

  /** Line-buffered sink for a child's stdout/stderr (secrets split across chunks are still caught). */
  stream(prefix = "") {
    let buf = "";
    return {
      write: (chunk) => {
        buf += chunk.toString("utf8");
        const lines = buf.split(/\r?\n/);
        buf = lines.pop() ?? "";
        if (buf.length > 64 * 1024) {
          lines.push(buf);
          buf = "";
        }
        for (const l of lines) this.line(prefix + l);
      },
      end: () => {
        if (buf) this.line(prefix + buf);
        buf = "";
      },
    };
  }

  close() {
    if (this.fd !== null) fs.closeSync(this.fd);
    this.fd = null;
  }
}

module.exports = { createRedactor, LogFile };
