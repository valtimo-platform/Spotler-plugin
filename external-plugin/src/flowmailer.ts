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


import { ErrorCode, failure, Result, success } from "./errors";
import { SpotlerConfig } from "./config";
import { SendRequest } from "./payload";

export const TOKEN_URL = "https://login.flowmailer.net/oauth/token";
export const API_BASE_URL = "https://api.flowmailer.net";
export const FLOWMAILER_MEDIA_TYPE = "application/vnd.flowmailer.v1.12+json;charset=UTF-8";
const MAX_ERROR_MESSAGE_LENGTH = 500;

export interface HttpRequest {
  method: "POST";
  url: string;
  headers: Record<string, string>;
  body: string;
}

export interface HttpResponse {
  status: number;
  headers: Record<string, string>;
  body: unknown;
}

/** Flowmailer `SubmitMessage`, field for field as the classic plugin serialises it. */
export interface SubmitMessage {
  attachments: never[];
  data: Record<string, unknown>;
  flowSelector: string;
  headerFromAddress: string;
  headerFromName: string;
  headerToAddress: string;
  headerToName: string;
  html: string;
  messageType: "EMAIL";
  recipientAddress: string;
  senderAddress: string;
  subject: string;
  text?: string;
}

export function buildTokenRequest(config: SpotlerConfig): HttpRequest {
  const body = [
    ["client_id", config.clientId],
    ["client_secret", config.clientSecret],
    ["grant_type", "client_credentials"],
  ]
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join("&");
  return {
    method: "POST",
    url: TOKEN_URL,
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body,
  };
}

export function parseTokenResponse(response: HttpResponse): Result<string> {
  if (!isSuccess(response.status)) {
    return failure(
      tokenErrorCode(response.status),
      describe("Flowmailer token request failed", response)
    );
  }
  const body = asObject(response.body);
  const token = body?.access_token;
  if (typeof token !== "string" || token.length === 0) {
    return failure("PROVIDER_UNAVAILABLE", "Flowmailer token response contained no access_token");
  }
  return success(token);
}

/** One message per recipient, whatever its type, like the classic plugin. `text` only when given. */
export function buildSubmitMessages(request: SendRequest): SubmitMessage[] {
  return request.recipients.map((recipient) => ({
    attachments: [],
    data: request.data,
    flowSelector: request.flowSelector,
    headerFromAddress: request.sender.email,
    headerFromName: request.sender.name ?? "",
    headerToAddress: recipient.email,
    headerToName: recipient.name ?? "",
    html: request.html ?? "",
    messageType: "EMAIL",
    recipientAddress: recipient.email,
    senderAddress: request.sender.email,
    subject: request.subject,
    ...(request.text !== undefined ? { text: request.text } : {}),
  }));
}

export function submitUrl(accountId: string): string {
  return `${API_BASE_URL}/${encodeURIComponent(accountId)}/messages/submit`;
}

export function buildSubmitRequest(accountId: string, token: string, message: SubmitMessage): HttpRequest {
  return {
    method: "POST",
    url: submitUrl(accountId),
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": FLOWMAILER_MEDIA_TYPE,
      Accept: FLOWMAILER_MEDIA_TYPE,
    },
    body: JSON.stringify(message),
  };
}

/** Flowmailer answers 201 with `Location: https://api.flowmailer.net/{account}/messages/{id}`. */
export function parseSubmitResponse(response: HttpResponse): Result<string | null> {
  if (!isSuccess(response.status)) {
    return failure(apiErrorCode(response.status), describe("Flowmailer rejected the message", response));
  }
  return success(messageIdFromLocation(header(response.headers, "location")));
}

export function messageIdFromLocation(location: string | undefined): string | null {
  if (!location) return null;
  const path = location.split(/[?#]/)[0];
  const id = path.split("/").filter((it) => it.length > 0).pop();
  return id && id !== "submit" ? id : null;
}

export function tokenErrorCode(status: number): ErrorCode {
  if (status === 400 || status === 401 || status === 403) return "PROVIDER_AUTH_FAILED";
  return clientOrUnavailable(status);
}

export function apiErrorCode(status: number): ErrorCode {
  if (status === 401 || status === 403) return "PROVIDER_AUTH_FAILED";
  return clientOrUnavailable(status);
}

function clientOrUnavailable(status: number): ErrorCode {
  if (status >= 400 && status < 500 && status !== 408 && status !== 429) return "PROVIDER_REJECTED";
  return "PROVIDER_UNAVAILABLE";
}

/**
 * Flowmailer's own message, never the raw body: `allErrors[].defaultMessage` for API validation errors,
 * `error_description`/`error` for OAuth errors and plugin-host errors.
 */
export function providerErrorMessage(body: unknown): string | null {
  const object = asObject(body);
  if (!object) return null;
  if (Array.isArray(object.allErrors)) {
    const messages = object.allErrors
      .map((it) => asObject(it))
      .filter((it): it is Record<string, unknown> => it !== null)
      .map((it) => {
        const message = typeof it.defaultMessage === "string" ? it.defaultMessage : typeof it.code === "string" ? it.code : null;
        if (!message) return null;
        return typeof it.field === "string" && it.field ? `${it.field}: ${message}` : message;
      })
      .filter((it): it is string => it !== null);
    if (messages.length > 0) return truncate(messages.join("; "));
  }
  for (const key of ["error_description", "message", "error"]) {
    const value = object[key];
    if (typeof value === "string" && value.length > 0) return truncate(value);
  }
  return null;
}

function describe(prefix: string, response: HttpResponse): string {
  const message = providerErrorMessage(response.body);
  return message ? `${prefix} (HTTP ${response.status}): ${message}` : `${prefix} (HTTP ${response.status})`;
}

function header(headers: Record<string, string> | undefined, name: string): string | undefined {
  if (!headers) return undefined;
  const key = Object.keys(headers).find((it) => it.toLowerCase() === name);
  return key ? headers[key] : undefined;
}

function isSuccess(status: number): boolean {
  return status >= 200 && status < 300;
}

function asObject(value: unknown): Record<string, unknown> | null {
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function truncate(value: string): string {
  return value.length > MAX_ERROR_MESSAGE_LENGTH ? `${value.slice(0, MAX_ERROR_MESSAGE_LENGTH)}…` : value;
}
