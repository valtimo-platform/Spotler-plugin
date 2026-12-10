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
import { SpotlerConfig } from "./config";
import {
  buildSubmitMessages,
  buildSubmitRequest,
  buildTokenRequest,
  HttpRequest,
  HttpResponse,
  parseSubmitResponse,
  parseTokenResponse,
} from "./flowmailer";
import { SendRequest } from "./payload";

export type HttpClient = (request: HttpRequest) => HttpResponse;

export interface Logger {
  info(message: string, data?: Record<string, unknown>): void;
  warn(message: string, data?: Record<string, unknown>): void;
  error(message: string, data?: Record<string, unknown>): void;
}

export interface SendResult {
  messageId: string | null;
}

/**
 * One token per invocation, then one submit per recipient. Ids of several submits are joined with ",".
 * Never logs the token, the addresses or the data.
 */
export function sendMail(
  config: SpotlerConfig,
  request: SendRequest,
  http: HttpClient,
  logger: Logger,
  context: Record<string, unknown> = {}
): Result<SendResult> {
  const logData = { ...context, reference: request.reference, flowSelector: request.flowSelector };

  const token = parseTokenResponse(call(http, buildTokenRequest(config)));
  if (!token.ok) {
    logger.error("Flowmailer token request failed", { ...logData, errorCode: token.errorCode });
    return token;
  }

  const messages = buildSubmitMessages(request);
  const messageIds: string[] = [];
  let submitted = 0;
  for (const message of messages) {
    const response = parseSubmitResponse(call(http, buildSubmitRequest(config.accountId, token.value, message)));
    if (!response.ok) {
      logger.error("Flowmailer submit failed", {
        ...logData,
        errorCode: response.errorCode,
        submitted,
        total: messages.length,
        messageIds,
      });
      const partial = submitted > 0 ? ` (${submitted} of ${messages.length} messages were already submitted)` : "";
      return failure(response.errorCode, `${response.errorMessage}${partial}`);
    }
    submitted++;
    if (response.value) messageIds.push(response.value);
  }

  const messageId = messageIds.length > 0 ? messageIds.join(",") : null;
  logger.info("Mail submitted to Flowmailer", { ...logData, messages: messages.length, messageIds });
  return success({ messageId });
}

function call(http: HttpClient, request: HttpRequest): HttpResponse {
  try {
    return http(request);
  } catch (e) {
    return { status: 502, headers: {}, body: { error: `HTTP call failed: ${(e as Error).message}` } };
  }
}
