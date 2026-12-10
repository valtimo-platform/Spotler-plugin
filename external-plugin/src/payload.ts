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


import { failure, Result, success, unsupported } from "./errors";
import {
  Mailbox,
  parseRecipientField,
  Recipient,
  typed,
  validateMailbox,
  validateMailboxes,
} from "./recipients";

export interface SendRequest {
  flowSelector: string;
  subject: string;
  sender: Mailbox;
  recipients: Recipient[];
  data: Record<string, unknown>;
  html?: string;
  text?: string;
  reference?: string;
}

const COMMON_CONTRACT_FIELDS = ["to", "cc", "bcc", "replyTo", "from", "subject", "attachments", "reference"];
const TEMPLATE_FIELDS = new Set([...COMMON_CONTRACT_FIELDS, "templateId", "placeholders"]);
const RENDERED_FIELDS = new Set([...COMMON_CONTRACT_FIELDS, "html", "text"]);
const MAX_SUBJECT_LENGTH = 998;
const MAX_FLOW_SELECTOR_LENGTH = 255;

interface ContractEnvelope {
  payload: Record<string, unknown>;
  sender: Mailbox;
  recipients: Recipient[];
  reference?: string;
}

/** `nl.gzac.mail@1` / `send-template` payload. GZAC validated it against the input schema; re-checked here. */
export function fromContractPayload(payload: unknown, defaultSender?: Mailbox): Result<SendRequest> {
  const envelope = contractEnvelope(payload, TEMPLATE_FIELDS, defaultSender);
  if (!envelope.ok) return envelope;
  const fields = envelope.value.payload;

  const flowSelector = requiredText(fields.templateId, "templateId", MAX_FLOW_SELECTOR_LENGTH);
  if (!flowSelector.ok) return flowSelector;
  const subject = optionalText(fields.subject, "subject", MAX_SUBJECT_LENGTH);
  if (!subject.ok) return subject;

  let data: Record<string, unknown> = {};
  if (fields.placeholders !== undefined && fields.placeholders !== null) {
    if (!isObject(fields.placeholders)) return failure("INVALID_PAYLOAD", "'placeholders' must be an object");
    data = fields.placeholders;
  }

  return success({
    flowSelector: flowSelector.value,
    subject: subject.value,
    sender: envelope.value.sender,
    recipients: envelope.value.recipients,
    data,
    reference: envelope.value.reference,
  });
}

/** `nl.gzac.mail@1` / `send-rendered` payload, sent through the configured flow without a template. */
export function fromRenderedPayload(
  payload: unknown,
  flowSelector: string,
  defaultSender?: Mailbox
): Result<SendRequest> {
  const envelope = contractEnvelope(payload, RENDERED_FIELDS, defaultSender);
  if (!envelope.ok) return envelope;
  const fields = envelope.value.payload;

  const subject = requiredText(fields.subject, "subject", MAX_SUBJECT_LENGTH);
  if (!subject.ok) return subject;
  const html = body(fields.html, "html");
  if (!html.ok) return html;
  const text = body(fields.text, "text");
  if (!text.ok) return text;
  if (!html.value && !text.value) return failure("INVALID_PAYLOAD", "'html' or 'text' is required");

  return success({
    flowSelector,
    subject: subject.value,
    sender: envelope.value.sender,
    recipients: envelope.value.recipients,
    data: {},
    ...(html.value ? { html: html.value } : {}),
    ...(text.value ? { text: text.value } : {}),
    reference: envelope.value.reference,
  });
}

/** Fields both contract operations share: unknown/unsupported fields, recipients, sender, reference. */
function contractEnvelope(
  payload: unknown,
  allowedFields: Set<string>,
  defaultSender: Mailbox | undefined
): Result<ContractEnvelope> {
  if (!isObject(payload)) return failure("INVALID_PAYLOAD", "Payload must be an object");
  for (const key of Object.keys(payload)) {
    if (!allowedFields.has(key)) return unsupported(key);
  }
  // Contract values are strings; only action properties may arrive as numbers.
  for (const field of ["subject", "templateId", "reference"]) {
    const value = payload[field];
    if (value !== undefined && value !== null && typeof value !== "string") {
      return failure("INVALID_PAYLOAD", `'${field}' must be a string`);
    }
  }
  if (isSet(payload.replyTo)) return unsupported("replyTo");
  if (isSet(payload.attachments)) return unsupported("attachments");

  const to = contractMailboxes(payload.to, "to");
  if (!to.ok) return to;
  const cc = contractMailboxes(payload.cc, "cc");
  if (!cc.ok) return cc;
  const bcc = contractMailboxes(payload.bcc, "bcc");
  if (!bcc.ok) return bcc;
  const recipients = typed(to.value, cc.value, bcc.value);
  if (!recipients.ok) return recipients;

  let sender: Result<Mailbox>;
  if (payload.from === undefined || payload.from === null) {
    if (!defaultSender) {
      return failure(
        "INVALID_PAYLOAD",
        "Spotler requires 'from' (or a default sender in the plugin configuration): Flowmailer needs a sender address"
      );
    }
    sender = success(defaultSender);
  } else {
    const from = toMailbox(payload.from, "from");
    if (!from.ok) return from;
    sender = validateMailbox(from.value, "from");
  }
  if (!sender.ok) return sender;

  const reference = optionalText(payload.reference, "reference", 255);
  if (!reference.ok) return reference;

  return success({
    payload,
    sender: sender.value,
    recipients: recipients.value,
    reference: reference.value || undefined,
  });
}

// Content is sent as-is: not trimmed, line breaks allowed.
function body(value: unknown, field: string): Result<string> {
  if (value === undefined || value === null) return success("");
  if (typeof value !== "string") return failure("INVALID_PAYLOAD", `'${field}' must be a string`);
  return success(value);
}

/** Flat properties of the `send-mail` direct action. */
export function fromActionProperties(
  properties: Record<string, unknown> | undefined,
  defaultSender?: Mailbox
): Result<SendRequest> {
  const props = properties ?? {};
  const to = parseRecipientField(props.to, "to");
  if (!to.ok) return to;
  const cc = parseRecipientField(props.cc, "cc");
  if (!cc.ok) return cc;
  const bcc = parseRecipientField(props.bcc, "bcc");
  if (!bcc.ok) return bcc;
  const recipients = typed(to.value, cc.value, bcc.value);
  if (!recipients.ok) return recipients;

  const senderEmail = optionalText(props.senderEmail, "senderEmail", 320);
  if (!senderEmail.ok) return senderEmail;
  const senderName = optionalText(props.senderName, "senderName", 255);
  if (!senderName.ok) return senderName;
  let sender: Result<Mailbox>;
  if (senderEmail.value) {
    sender = validateMailbox(
      senderName.value ? { email: senderEmail.value, name: senderName.value } : { email: senderEmail.value },
      "senderEmail"
    );
  } else if (defaultSender) {
    sender = success(senderName.value ? { email: defaultSender.email, name: senderName.value } : defaultSender);
  } else {
    return failure("INVALID_PAYLOAD", "'senderEmail' is required when the plugin configuration has no default sender");
  }
  if (!sender.ok) return sender;

  const flowSelector = requiredText(props.flowSelector, "flowSelector", MAX_FLOW_SELECTOR_LENGTH);
  if (!flowSelector.ok) return flowSelector;
  const subject = requiredText(props.subject, "subject", MAX_SUBJECT_LENGTH);
  if (!subject.ok) return subject;
  const data = parseData(props.data);
  if (!data.ok) return data;

  return success({
    flowSelector: flowSelector.value,
    subject: subject.value,
    sender: sender.value,
    recipients: recipients.value,
    data: data.value,
  });
}

/** `data` arrives as a JSON string from the generated form, or as an object from a `pv:` expression. */
export function parseData(value: unknown): Result<Record<string, unknown>> {
  if (value === undefined || value === null) return success({});
  if (isObject(value)) return success(value);
  if (typeof value !== "string") return failure("INVALID_PAYLOAD", "'data' must be a JSON object");
  if (value.trim().length === 0) return success({});
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch (e) {
    return failure("INVALID_PAYLOAD", `'data' is not valid JSON: ${(e as Error).message}`);
  }
  if (!isObject(parsed)) return failure("INVALID_PAYLOAD", "'data' must be a JSON object, e.g. {\"name\": \"Jan\"}");
  return success(parsed);
}

function contractMailboxes(value: unknown, field: string): Result<Mailbox[]> {
  if (value === undefined || value === null) return success([]);
  if (!Array.isArray(value)) return failure("INVALID_PAYLOAD", `'${field}' must be an array`);
  const mailboxes: Mailbox[] = [];
  for (const item of value) {
    const mailbox = toMailbox(item, field);
    if (!mailbox.ok) return mailbox;
    mailboxes.push(mailbox.value);
  }
  return validateMailboxes(mailboxes, field);
}

function toMailbox(value: unknown, field: string): Result<Mailbox> {
  if (!isObject(value) || typeof value.email !== "string") {
    return failure("INVALID_PAYLOAD", `'${field}' entries must be objects with an 'email'`);
  }
  if (value.name !== undefined && typeof value.name !== "string") {
    return failure("INVALID_PAYLOAD", `'${field}.name' must be a string`);
  }
  const unknown = Object.keys(value).find((key) => key !== "email" && key !== "name");
  if (unknown !== undefined) return unsupported(`${field}.${unknown}`);
  const email = value.email.trim();
  const name = typeof value.name === "string" ? value.name.trim() : "";
  return success(name ? { email, name } : { email });
}

function requiredText(value: unknown, field: string, maxLength: number): Result<string> {
  const text = optionalText(value, field, maxLength);
  if (!text.ok) return text;
  if (!text.value) return failure("INVALID_PAYLOAD", `'${field}' is required`);
  return text;
}

function optionalText(value: unknown, field: string, maxLength: number): Result<string> {
  if (value === undefined || value === null) return success("");
  if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") {
    return failure("INVALID_PAYLOAD", `'${field}' must be a string`);
  }
  const text = String(value).trim();
  if (text.length > maxLength) return failure("INVALID_PAYLOAD", `'${field}' exceeds ${maxLength} characters`);
  if (/[\r\n]/.test(text)) {
    return failure("INVALID_PAYLOAD", `'${field}' must not contain line breaks`);
  }
  return success(text);
}

function isSet(value: unknown): boolean {
  if (value === undefined || value === null) return false;
  return !Array.isArray(value) || value.length > 0;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
