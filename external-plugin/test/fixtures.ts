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


import { SpotlerConfig } from "../src/config";
import { HttpRequest, HttpResponse } from "../src/flowmailer";
import { SendRequest } from "../src/payload";
import { Logger } from "../src/send";

export const config: SpotlerConfig = { clientId: "client-1", clientSecret: "s3cr3t&=", accountId: "520" };

export const request: SendRequest = {
  flowSelector: "flow.welcome",
  subject: "Welkom",
  sender: { email: "noreply@gemeente.nl", name: "Gemeente" },
  recipients: [
    { email: "jan@example.nl", name: "Jan", type: "TO" },
    { email: "cc@example.nl", type: "CC" },
  ],
  data: { name: "Jan" },
};

export const tokenOk: HttpResponse = {
  status: 200,
  headers: { "content-type": "application/json" },
  body: { access_token: "tok-123", expires_in: 60, scope: "api", token_type: "bearer" },
};

export function created(id: string): HttpResponse {
  return { status: 201, headers: { location: `https://api.flowmailer.net/520/messages/${id}` }, body: "" };
}

export function fakeHttp(...responses: HttpResponse[]) {
  const calls: HttpRequest[] = [];
  const http = (req: HttpRequest): HttpResponse => {
    calls.push(req);
    const next = responses.shift();
    if (!next) throw new Error("unexpected call");
    return next;
  };
  return { http, calls };
}

export function recordingLogger() {
  const entries: { level: string; message: string; data?: Record<string, unknown> }[] = [];
  const logger: Logger = {
    info: (message, data) => entries.push({ level: "info", message, data }),
    warn: (message, data) => entries.push({ level: "warn", message, data }),
    error: (message, data) => entries.push({ level: "error", message, data }),
  };
  return { logger, entries };
}
