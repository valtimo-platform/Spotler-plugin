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
import type { ActionInput, ContractCallInput } from "@valtimo/plugin-sdk";
import { handleSendMailAction, handleSendRendered, handleSendTemplate } from "../src/handlers";
import { readConfig, requireRenderedFlowSelector, SpotlerConfig } from "../src/config";
import { created, fakeHttp, recordingLogger, tokenOk } from "./fixtures";

const configuration = { clientId: "client-1", clientSecret: "secret", accountId: "520" };

function actionInput(properties: Record<string, unknown>): ActionInput {
  return {
    actionKey: "send-mail",
    configurationId: "c1",
    configuration,
    processInstanceId: "p1",
    documentId: "d1",
    activityId: "a1",
    properties,
  } as ActionInput;
}

function contractInput(payload: unknown, operation = "send-template"): ContractCallInput {
  return {
    contract: "nl.gzac.mail@1",
    operation,
    configurationId: "c1",
    configuration,
    caller: { pluginId: "ritense.mail", version: "0.1.0", configurationId: "c2" },
    payload,
  } as ContractCallInput;
}

describe("send-mail action", () => {
  it("completes with the message id", () => {
    const { http, calls } = fakeHttp(tokenOk, created("id-1"));
    const output = handleSendMailAction(
      actionInput({
        to: "jan@example.nl",
        senderEmail: "noreply@gemeente.nl",
        flowSelector: "flow.welcome",
        subject: "Welkom",
        data: '{"name":"Jan"}',
      }),
      { http, logger: recordingLogger().logger }
    );
    expect(output).toEqual({ status: "completed", result: { messageId: "id-1" } });
    expect(JSON.parse(calls[1].body)).toMatchObject({ flowSelector: "flow.welcome", data: { name: "Jan" }, headerFromName: "" });
  });

  it("returns INVALID_PAYLOAD for bad data without calling Flowmailer", () => {
    const { http, calls } = fakeHttp();
    const output = handleSendMailAction(
      actionInput({ to: "jan@example.nl", senderEmail: "noreply@gemeente.nl", flowSelector: "f", subject: "s", data: "{" }),
      { http, logger: recordingLogger().logger }
    );
    expect(output).toMatchObject({ status: "error", errorCode: "INVALID_PAYLOAD" });
    expect(calls).toHaveLength(0);
  });
});

describe("send-template contract operation", () => {
  const payload = {
    to: [{ email: "jan@example.nl" }],
    from: { email: "noreply@gemeente.nl" },
    templateId: "flow.welcome",
    reference: "ref-1",
  };

  it("completes with the message id", () => {
    const { http } = fakeHttp(tokenOk, created("id-1"));
    expect(handleSendTemplate(contractInput(payload), { http, logger: recordingLogger().logger })).toEqual({
      status: "completed",
      result: { messageId: "id-1" },
    });
  });

  it("returns UNSUPPORTED_FIELD for attachments and logs the reference", () => {
    const { http, calls } = fakeHttp();
    const { logger, entries } = recordingLogger();
    const output = handleSendTemplate(
      contractInput({ ...payload, attachments: [{ filename: "a.pdf", contentBase64: "AA==" }] }),
      { http, logger }
    );
    expect(output).toEqual({ status: "error", errorCode: "UNSUPPORTED_FIELD", errorMessage: "Spotler does not support attachments" });
    expect(calls).toHaveLength(0);
    expect(entries[0].data).toMatchObject({ reference: "ref-1", configurationId: "c1" });
  });

  it("uses the configured default sender when from is absent", () => {
    const { http, calls } = fakeHttp(tokenOk, created("id-1"));
    const { from: _from, ...withoutFrom } = payload;
    const input = contractInput(withoutFrom);
    input.configuration = { ...configuration, defaultSenderEmail: "default@gemeente.nl", defaultSenderName: "Standaard" };
    expect(handleSendTemplate(input, { http, logger: recordingLogger().logger })).toMatchObject({ status: "completed" });
    expect(JSON.parse(calls[1].body)).toMatchObject({
      senderAddress: "default@gemeente.nl",
      headerFromAddress: "default@gemeente.nl",
      headerFromName: "Standaard",
    });
  });

  it("returns INVALID_CONFIGURATION for an invalid default sender without calling Flowmailer", () => {
    const { http, calls } = fakeHttp();
    const input = contractInput(payload);
    input.configuration = { ...configuration, defaultSenderEmail: "broken" };
    expect(handleSendTemplate(input, { http, logger: recordingLogger().logger })).toMatchObject({
      status: "error",
      errorCode: "INVALID_CONFIGURATION",
    });
    expect(calls).toHaveLength(0);
  });

  it("maps an API 403 to PROVIDER_AUTH_FAILED", () => {
    const { http } = fakeHttp(tokenOk, { status: 403, headers: {}, body: "" });
    expect(handleSendTemplate(contractInput(payload), { http, logger: recordingLogger().logger })).toMatchObject({
      status: "error",
      errorCode: "PROVIDER_AUTH_FAILED",
    });
  });
});

describe("send-rendered contract operation", () => {
  const payload = {
    to: [{ email: "jan@example.nl" }, { email: "piet@example.nl" }],
    from: { email: "noreply@gemeente.nl" },
    subject: "Welkom",
    html: "<p>Geheime inhoud</p>",
    text: "Geheime inhoud",
    reference: "ref-1",
  };

  function renderedInput(body: unknown = payload) {
    const input = contractInput(body, "send-rendered");
    input.configuration = { ...configuration, renderedFlowSelector: "flow.rendered" };
    return input;
  }

  it("submits the content through the configured flow and completes with the message ids", () => {
    const { http, calls } = fakeHttp(tokenOk, created("id-1"), created("id-2"));
    const { logger, entries } = recordingLogger();
    expect(handleSendRendered(renderedInput(), { http, logger })).toEqual({
      status: "completed",
      result: { messageId: "id-1,id-2" },
    });
    expect(calls).toHaveLength(3);
    expect(JSON.parse(calls[1].body)).toMatchObject({
      flowSelector: "flow.rendered",
      data: {},
      subject: "Welkom",
      html: "<p>Geheime inhoud</p>",
      text: "Geheime inhoud",
      recipientAddress: "jan@example.nl",
    });
    expect(entries[entries.length - 1].data).toMatchObject({ reference: "ref-1", operation: "send-rendered", flowSelector: "flow.rendered" });
    expect(JSON.stringify(entries)).not.toContain("Geheime inhoud");
  });

  it("returns INVALID_CONFIGURATION without renderedFlowSelector, without calling Flowmailer", () => {
    const { http, calls } = fakeHttp();
    const input = contractInput(payload, "send-rendered");
    const output = handleSendRendered(input, { http, logger: recordingLogger().logger });
    expect(output).toMatchObject({ status: "error", errorCode: "INVALID_CONFIGURATION" });
    expect((output as { errorMessage: string }).errorMessage).toContain("renderedFlowSelector");
    expect(calls).toHaveLength(0);
  });

  it("returns UNSUPPORTED_FIELD for replyTo", () => {
    const { http, calls } = fakeHttp();
    expect(handleSendRendered(renderedInput({ ...payload, replyTo: [{ email: "r@x.nl" }] }), { http, logger: recordingLogger().logger }))
      .toEqual({ status: "error", errorCode: "UNSUPPORTED_FIELD", errorMessage: "Spotler does not support replyTo" });
    expect(calls).toHaveLength(0);
  });

  it("reports a partial send when a later submit fails", () => {
    const { http } = fakeHttp(tokenOk, created("id-1"), { status: 503, headers: {}, body: "" });
    const output = handleSendRendered(renderedInput(), { http, logger: recordingLogger().logger });
    expect(output).toMatchObject({ status: "error", errorCode: "PROVIDER_UNAVAILABLE" });
    expect((output as { errorMessage: string }).errorMessage).toContain("1 of 2 messages were already submitted");
  });
});

describe("readConfig", () => {
  it("requires all properties and a path-safe account id", () => {
    expect(readConfig(configuration)).toEqual({ ok: true, value: configuration });
    expect(readConfig({ clientId: "x" })).toMatchObject({ ok: false, errorCode: "INVALID_CONFIGURATION" });
    expect(readConfig({ ...configuration, accountId: "../x" })).toMatchObject({ ok: false, errorCode: "INVALID_CONFIGURATION" });
    expect(readConfig({ ...configuration, accountId: 520 })).toMatchObject({ ok: true, value: { accountId: "520" } });
  });

  it("reads an optional default sender", () => {
    expect(readConfig({ ...configuration, defaultSenderEmail: " noreply@gemeente.nl ", defaultSenderName: "Gemeente" })).toEqual({
      ok: true,
      value: { ...configuration, defaultSender: { email: "noreply@gemeente.nl", name: "Gemeente" } },
    });
    expect(readConfig({ ...configuration, defaultSenderEmail: "", defaultSenderName: "" })).toEqual({ ok: true, value: configuration });
  });

  it("reads an optional rendered flow selector", () => {
    const config = readConfig({ ...configuration, renderedFlowSelector: " flow.rendered " });
    expect(config).toEqual({ ok: true, value: { ...configuration, renderedFlowSelector: "flow.rendered" } });
    expect(requireRenderedFlowSelector((config as { value: SpotlerConfig }).value)).toEqual({ ok: true, value: "flow.rendered" });
    expect(requireRenderedFlowSelector({ ...configuration })).toMatchObject({ ok: false, errorCode: "INVALID_CONFIGURATION" });
    expect(readConfig({ ...configuration, renderedFlowSelector: "x".repeat(256) })).toMatchObject({
      ok: false,
      errorCode: "INVALID_CONFIGURATION",
    });
  });

  it("rejects an invalid default sender with INVALID_CONFIGURATION", () => {
    expect(readConfig({ ...configuration, defaultSenderEmail: "not-an-address" })).toMatchObject({
      ok: false,
      errorCode: "INVALID_CONFIGURATION",
    });
    expect(readConfig({ ...configuration, defaultSenderName: "Gemeente" })).toMatchObject({
      ok: false,
      errorCode: "INVALID_CONFIGURATION",
    });
  });
});
