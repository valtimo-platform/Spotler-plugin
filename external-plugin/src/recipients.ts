/*
 * Copyright 2015-2026 Ritense BV, the Netherlands.
 *
 * Licensed under EUPL, Version 1.2 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 * https://joinup.ec.europa.eu/collection/eupl/eupl-text-eupl-12
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" basis,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */


import { failure, Result, success } from "./errors";

export const MAX_RECIPIENTS_TOTAL = 50;
const MAX_EMAIL_LENGTH = 320;
const MAX_NAME_LENGTH = 255;
const EMAIL_PATTERN = /^[^\s@<>(),;:"\[\]\\]+@[^\s@<>(),;:"\[\]\\]+\.[^\s@<>(),;:"\[\]\\]+$/;
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

export interface Mailbox {
  email: string;
  name?: string;
}

export type RecipientType = "TO" | "CC" | "BCC";

export interface Recipient extends Mailbox {
  type: RecipientType;
}

/**
 * Direct-action recipient field: `a@x.nl, B <b@y.nl>, "Doe, J" <c@z.nl>`, a JSON array of such strings,
 * or a list of strings from a process variable.
 */
export function parseRecipientField(value: unknown, field: string): Result<Mailbox[]> {
  if (value === undefined || value === null) return success([]);
  let tokens: string[];
  if (Array.isArray(value)) {
    if (!value.every((it) => typeof it === "string")) {
      return failure("INVALID_PAYLOAD", `'${field}' must be a string or a list of strings`);
    }
    tokens = value.flatMap((it: string) => splitAddresses(it));
  } else if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.startsWith("[")) {
      const parsed = parseJsonStringArray(trimmed);
      if (!parsed) return failure("INVALID_PAYLOAD", `'${field}' is not a valid JSON array of strings`);
      tokens = parsed.flatMap((it) => splitAddresses(it));
    } else {
      tokens = splitAddresses(trimmed);
    }
  } else {
    return failure("INVALID_PAYLOAD", `'${field}' must be a string`);
  }
  return validateMailboxes(tokens.map(parseMailbox), field);
}

function parseJsonStringArray(value: string): string[] | null {
  try {
    const parsed: unknown = JSON.parse(value);
    if (Array.isArray(parsed) && parsed.every((it) => typeof it === "string")) return parsed as string[];
  } catch {
    // fall through
  }
  return null;
}

// Splits on commas and semicolons outside double quotes and angle brackets.
export function splitAddresses(value: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let inQuotes = false;
  let inAngle = false;
  for (const c of value) {
    if (c === '"' && !inAngle) inQuotes = !inQuotes;
    else if (c === "<" && !inQuotes) inAngle = true;
    else if (c === ">" && !inQuotes) inAngle = false;
    if ((c === "," || c === ";") && !inQuotes && !inAngle) {
      tokens.push(current);
      current = "";
    } else {
      current += c;
    }
  }
  tokens.push(current);
  return tokens.map((it) => it.trim()).filter((it) => it.length > 0);
}

export function parseMailbox(token: string): Mailbox {
  const match = /^(.*?)\s*<([^<>]*)>$/.exec(token.trim());
  if (!match) return { email: token.trim() };
  let name = match[1].trim();
  if (name.length >= 2 && name.startsWith('"') && name.endsWith('"')) name = name.slice(1, -1).trim();
  const email = match[2].trim();
  return name.length > 0 ? { email, name } : { email };
}

export function validateMailboxes(mailboxes: Mailbox[], field: string): Result<Mailbox[]> {
  for (const mailbox of mailboxes) {
    const error = mailboxError(mailbox, field);
    if (error) return failure("INVALID_PAYLOAD", error);
  }
  return success(mailboxes);
}

export function validateMailbox(mailbox: Mailbox, field: string): Result<Mailbox> {
  const error = mailboxError(mailbox, field);
  return error ? failure("INVALID_PAYLOAD", error) : success(mailbox);
}

function mailboxError(mailbox: Mailbox, field: string): string | null {
  if (CONTROL_CHARS.test(mailbox.email) || (mailbox.name !== undefined && CONTROL_CHARS.test(mailbox.name))) {
    return `'${field}' must not contain control characters`;
  }
  if (mailbox.email.length > MAX_EMAIL_LENGTH || !EMAIL_PATTERN.test(mailbox.email)) {
    return `Invalid email address in '${field}': '${maskEmail(mailbox.email)}'`;
  }
  if (mailbox.name !== undefined && mailbox.name.length > MAX_NAME_LENGTH) {
    return `A name in '${field}' exceeds ${MAX_NAME_LENGTH} characters`;
  }
  return null;
}

/** Keeps the domain, hides the local part: `j***@example.nl`. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at <= 0) return email.length > 0 ? `${email[0]}***` : "";
  return `${email[0]}***${email.slice(at)}`;
}

export function typed(to: Mailbox[], cc: Mailbox[], bcc: Mailbox[]): Result<Recipient[]> {
  const recipients: Recipient[] = [
    ...to.map((it) => ({ ...it, type: "TO" as const })),
    ...cc.map((it) => ({ ...it, type: "CC" as const })),
    ...bcc.map((it) => ({ ...it, type: "BCC" as const })),
  ];
  if (to.length === 0) return failure("INVALID_PAYLOAD", "'to' must contain at least one recipient");
  if (recipients.length > MAX_RECIPIENTS_TOTAL) {
    return failure(
      "INVALID_PAYLOAD",
      `Too many recipients: ${recipients.length} (max ${MAX_RECIPIENTS_TOTAL} across to, cc and bcc)`
    );
  }
  return success(recipients);
}
