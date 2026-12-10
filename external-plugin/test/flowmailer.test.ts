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
import {
  apiErrorCode,
  buildSubmitMessages,
  buildSubmitRequest,
  buildTokenRequest,
  FLOWMAILER_MEDIA_TYPE,
  messageIdFromLocation,
  parseSubmitResponse,
  parseTokenResponse,
  providerErrorMessage,
  tokenErrorCode,
} from "../src/flowmailer";
import { config, created, request, tokenOk } from "./fixtures";

describe("token request", () => {
  it("posts client credentials form-encoded to the Flowmailer login host", () => {
    expect(buildTokenRequest(config)).toEqual({
      method: "POST",
      url: "https://login.flowmailer.net/oauth/token",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: "client_id=client-1&client_secret=s3cr3t%26%3D&grant_type=client_credentials",
    });
  });

  it("reads access_token", () => {
    expect(parseTokenResponse(tokenOk)).toEqual({ ok: true, value: "tok-123" });
    expect(parseTokenResponse({ ...tokenOk, body: {} })).toMatchObject({ ok: false, errorCode: "PROVIDER_UNAVAILABLE" });
  });

  it("maps token failures", () => {
    const res = parseTokenResponse({
      status: 401,
      headers: {},
      body: { error: "invalid_client", error_description: "Bad client credentials" },
    });
    expect(res).toEqual({
      ok: false,
      errorCode: "PROVIDER_AUTH_FAILED",
      errorMessage: "Flowmailer token request failed (HTTP 401): Bad client credentials",
    });
    expect(tokenErrorCode(400)).toBe("PROVIDER_AUTH_FAILED");
    expect(tokenErrorCode(404)).toBe("PROVIDER_REJECTED");
    expect(tokenErrorCode(429)).toBe("PROVIDER_UNAVAILABLE");
    expect(tokenErrorCode(503)).toBe("PROVIDER_UNAVAILABLE");
  });
});

describe("submit", () => {
  it("builds one SubmitMessage per recipient, whatever its type", () => {
    const messages = buildSubmitMessages(request);
    expect(messages).toEqual([
      {
        attachments: [],
        data: { name: "Jan" },
        flowSelector: "flow.welcome",
        headerFromAddress: "noreply@gemeente.nl",
        headerFromName: "Gemeente",
        headerToAddress: "jan@example.nl",
        headerToName: "Jan",
        html: "",
        messageType: "EMAIL",
        recipientAddress: "jan@example.nl",
        senderAddress: "noreply@gemeente.nl",
        subject: "Welkom",
      },
      expect.objectContaining({ headerToAddress: "cc@example.nl", headerToName: "", recipientAddress: "cc@example.nl" }),
    ]);
  });

  it("carries rendered html and text, without template data", () => {
    const [message] = buildSubmitMessages({
      ...request,
      flowSelector: "flow.rendered",
      data: {},
      html: "<p>Hallo</p>",
      text: "Hallo",
    });
    expect(message).toMatchObject({ flowSelector: "flow.rendered", data: {}, html: "<p>Hallo</p>", text: "Hallo", subject: "Welkom" });
  });

  it("sets text only when given and html empty when absent", () => {
    expect(buildSubmitMessages({ ...request, html: "<p>x</p>" })[0]).not.toHaveProperty("text");
    expect(buildSubmitMessages({ ...request, text: "x" })[0]).toMatchObject({ html: "", text: "x" });
  });

  it("posts to /{accountId}/messages/submit with the Flowmailer media type", () => {
    const [message] = buildSubmitMessages(request);
    const req = buildSubmitRequest("520", "tok-123", message);
    expect(req.url).toBe("https://api.flowmailer.net/520/messages/submit");
    expect(req.headers).toEqual({
      Authorization: "Bearer tok-123",
      "Content-Type": FLOWMAILER_MEDIA_TYPE,
      Accept: FLOWMAILER_MEDIA_TYPE,
    });
    expect(JSON.parse(req.body)).toEqual(message);
  });

  it("returns the message id from the Location header", () => {
    expect(parseSubmitResponse(created("202106110944460bfd0ca81fd281ef9e"))).toEqual({
      ok: true,
      value: "202106110944460bfd0ca81fd281ef9e",
    });
    expect(parseSubmitResponse({ status: 201, headers: { Location: "/520/messages/abc" }, body: "" })).toEqual({ ok: true, value: "abc" });
    expect(parseSubmitResponse({ status: 201, headers: {}, body: "" })).toEqual({ ok: true, value: null });
    expect(messageIdFromLocation("https://api.flowmailer.net/520/messages/abc/?x=1")).toBe("abc");
  });

  it("maps API failures with Flowmailer's own message, not the body", () => {
    const res = parseSubmitResponse({
      status: 400,
      headers: {},
      body: {
        allErrors: [
          { code: "NotNull", defaultMessage: "may not be null", field: "recipientAddress", rejectedValue: "secret@x.nl" },
          { code: "Unknown" },
        ],
      },
    });
    expect(res).toEqual({
      ok: false,
      errorCode: "PROVIDER_REJECTED",
      errorMessage: "Flowmailer rejected the message (HTTP 400): recipientAddress: may not be null; Unknown",
    });
    expect(JSON.stringify(res)).not.toContain("secret@x.nl");
    expect(apiErrorCode(401)).toBe("PROVIDER_AUTH_FAILED");
    expect(apiErrorCode(403)).toBe("PROVIDER_AUTH_FAILED");
    expect(apiErrorCode(422)).toBe("PROVIDER_REJECTED");
    expect(apiErrorCode(429)).toBe("PROVIDER_UNAVAILABLE");
    expect(apiErrorCode(500)).toBe("PROVIDER_UNAVAILABLE");
    expect(apiErrorCode(502)).toBe("PROVIDER_UNAVAILABLE");
  });
});

describe("providerErrorMessage", () => {
  it("handles strings, unknown shapes and long messages", () => {
    expect(providerErrorMessage('{"message":"Bad"}')).toBe("Bad");
    expect(providerErrorMessage("<html>oops</html>")).toBeNull();
    expect(providerErrorMessage({ foo: 1 })).toBeNull();
    expect(providerErrorMessage({ error: "x".repeat(600) })!.length).toBe(501);
  });
});
