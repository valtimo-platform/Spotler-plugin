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


import { describe, expect, it } from "vitest";
import { sendMail } from "../src/send";
import { config, created, fakeHttp, recordingLogger, request, tokenOk } from "./fixtures";

describe("sendMail", () => {
  it("fetches one token and submits once per recipient", () => {
    const { http, calls } = fakeHttp(tokenOk, created("id-1"), created("id-2"));
    const { logger, entries } = recordingLogger();
    const result = sendMail(config, { ...request, reference: "ref-9" }, http, logger, { configurationId: "c1" });

    expect(result).toEqual({ ok: true, value: { messageId: "id-1,id-2" } });
    expect(calls.map((it) => it.url)).toEqual([
      "https://login.flowmailer.net/oauth/token",
      "https://api.flowmailer.net/520/messages/submit",
      "https://api.flowmailer.net/520/messages/submit",
    ]);
    expect(entries).toEqual([
      {
        level: "info",
        message: "Mail submitted to Flowmailer",
        data: { configurationId: "c1", reference: "ref-9", flowSelector: "flow.welcome", messages: 2, messageIds: ["id-1", "id-2"] },
      },
    ]);
  });

  it("returns a null messageId when Flowmailer returns no Location", () => {
    const { http } = fakeHttp(tokenOk, { status: 201, headers: {}, body: "" }, { status: 201, headers: {}, body: "" });
    expect(sendMail(config, request, http, recordingLogger().logger)).toEqual({ ok: true, value: { messageId: null } });
  });

  it("stops at a token failure", () => {
    const { http, calls } = fakeHttp({ status: 401, headers: {}, body: { error: "invalid_client" } });
    const result = sendMail(config, request, http, recordingLogger().logger);
    expect(result).toMatchObject({ ok: false, errorCode: "PROVIDER_AUTH_FAILED" });
    expect(calls).toHaveLength(1);
  });

  it("reports how many messages went out before a failure", () => {
    const { http } = fakeHttp(tokenOk, created("id-1"), { status: 503, headers: {}, body: "" });
    const result = sendMail(config, request, http, recordingLogger().logger);
    expect(result).toEqual({
      ok: false,
      errorCode: "PROVIDER_UNAVAILABLE",
      errorMessage: "Flowmailer rejected the message (HTTP 503) (1 of 2 messages were already submitted)",
    });
  });

  it("maps a thrown HTTP call to PROVIDER_UNAVAILABLE", () => {
    const http = () => {
      throw new Error("boom");
    };
    expect(sendMail(config, request, http, recordingLogger().logger)).toMatchObject({ ok: false, errorCode: "PROVIDER_UNAVAILABLE" });
  });

  it("never logs the token, the secret, addresses or data", () => {
    const { http } = fakeHttp(tokenOk, created("id-1"), { status: 400, headers: {}, body: { allErrors: [{ defaultMessage: "bad" }] } });
    const { logger, entries } = recordingLogger();
    sendMail(config, request, http, logger);
    const logged = JSON.stringify(entries);
    for (const secret of ["tok-123", "s3cr3t", "jan@example.nl", "cc@example.nl", "Jan"]) {
      expect(logged).not.toContain(secret);
    }
  });
});
