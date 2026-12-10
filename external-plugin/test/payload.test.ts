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
import { fromActionProperties, fromContractPayload, fromRenderedPayload, parseData } from "../src/payload";

const contract = {
  to: [{ email: "jan@example.nl", name: "Jan" }],
  from: { email: "noreply@gemeente.nl", name: "Gemeente" },
  templateId: "flow.welcome",
  placeholders: { name: "Jan", nested: { a: 1 } },
};

describe("fromContractPayload", () => {
  it("maps templateId, placeholders, from and recipients", () => {
    const result = fromContractPayload({
      ...contract,
      cc: [{ email: "cc@example.nl" }],
      bcc: [{ email: "bcc@example.nl" }],
      subject: "Welkom",
      reference: "ref-1",
    });
    expect(result).toEqual({
      ok: true,
      value: {
        flowSelector: "flow.welcome",
        subject: "Welkom",
        sender: { email: "noreply@gemeente.nl", name: "Gemeente" },
        recipients: [
          { email: "jan@example.nl", name: "Jan", type: "TO" },
          { email: "cc@example.nl", type: "CC" },
          { email: "bcc@example.nl", type: "BCC" },
        ],
        data: { name: "Jan", nested: { a: 1 } },
        reference: "ref-1",
      },
    });
  });

  it("defaults subject and placeholders like the classic plugin", () => {
    const result = fromContractPayload({ ...contract, placeholders: undefined });
    expect(result).toMatchObject({ ok: true, value: { subject: "", data: {} } });
  });

  it.each([
    ["replyTo", { replyTo: [{ email: "r@x.nl" }] }],
    ["attachments", { attachments: [{ filename: "a.pdf", contentBase64: "AA==" }] }],
    ["html", { html: "<p>x</p>" }],
  ])("refuses %s with UNSUPPORTED_FIELD", (field, extra) => {
    expect(fromContractPayload({ ...contract, ...extra })).toEqual({
      ok: false,
      errorCode: "UNSUPPORTED_FIELD",
      errorMessage: `Spotler does not support ${field}`,
    });
  });

  it("ignores empty replyTo and attachments", () => {
    expect(fromContractPayload({ ...contract, replyTo: [], attachments: [] })).toMatchObject({ ok: true });
  });

  it("requires from unless the configuration has a default sender", () => {
    const { from: _from, ...withoutFrom } = contract;
    expect(fromContractPayload(withoutFrom)).toMatchObject({ ok: false, errorCode: "INVALID_PAYLOAD" });
    expect(fromContractPayload(withoutFrom, { email: "default@gemeente.nl", name: "Standaard" })).toMatchObject({
      ok: true,
      value: { sender: { email: "default@gemeente.nl", name: "Standaard" } },
    });
  });

  it("prefers from over the default sender", () => {
    expect(fromContractPayload(contract, { email: "default@gemeente.nl" })).toMatchObject({
      ok: true,
      value: { sender: { email: "noreply@gemeente.nl", name: "Gemeente" } },
    });
  });

  it("rejects invalid payloads", () => {
    expect(fromContractPayload(null)).toMatchObject({ ok: false, errorCode: "INVALID_PAYLOAD" });
    expect(fromContractPayload({ ...contract, to: [] })).toMatchObject({ ok: false, errorCode: "INVALID_PAYLOAD" });
    expect(fromContractPayload({ ...contract, to: [{ email: "x" }] })).toMatchObject({ ok: false, errorCode: "INVALID_PAYLOAD" });
    expect(fromContractPayload({ ...contract, templateId: " " })).toMatchObject({ ok: false, errorCode: "INVALID_PAYLOAD" });
    expect(fromContractPayload({ ...contract, placeholders: [1] })).toMatchObject({ ok: false, errorCode: "INVALID_PAYLOAD" });
    expect(fromContractPayload({ ...contract, subject: "a\r\nBcc: x" })).toMatchObject({ ok: false, errorCode: "INVALID_PAYLOAD" });
  });
});

describe("fromRenderedPayload", () => {
  const rendered = {
    to: [{ email: "jan@example.nl", name: "Jan" }],
    cc: [{ email: "cc@example.nl" }],
    from: { email: "noreply@gemeente.nl", name: "Gemeente" },
    subject: "Welkom",
    html: "<p>Hallo Jan</p>\n",
    reference: "ref-1",
  };

  it("maps subject, html, recipients and the configured flow, with empty data", () => {
    expect(fromRenderedPayload(rendered, "flow.rendered")).toEqual({
      ok: true,
      value: {
        flowSelector: "flow.rendered",
        subject: "Welkom",
        sender: { email: "noreply@gemeente.nl", name: "Gemeente" },
        recipients: [
          { email: "jan@example.nl", name: "Jan", type: "TO" },
          { email: "cc@example.nl", type: "CC" },
        ],
        data: {},
        html: "<p>Hallo Jan</p>\n",
        reference: "ref-1",
      },
    });
  });

  it("accepts text alone and html and text together", () => {
    const { html: _html, ...withoutHtml } = rendered;
    const textOnly = fromRenderedPayload({ ...withoutHtml, text: "Hallo\nJan" }, "f");
    expect(textOnly).toMatchObject({ ok: true, value: { text: "Hallo\nJan" } });
    expect((textOnly as { value: object }).value).not.toHaveProperty("html");
    expect(fromRenderedPayload({ ...rendered, text: "Hallo" }, "f")).toMatchObject({
      ok: true,
      value: { html: "<p>Hallo Jan</p>\n", text: "Hallo" },
    });
  });

  it("uses the default sender when from is absent", () => {
    const { from: _from, ...withoutFrom } = rendered;
    expect(fromRenderedPayload(withoutFrom, "f")).toMatchObject({ ok: false, errorCode: "INVALID_PAYLOAD" });
    expect(fromRenderedPayload(withoutFrom, "f", { email: "default@gemeente.nl" })).toMatchObject({
      ok: true,
      value: { sender: { email: "default@gemeente.nl" } },
    });
  });

  it.each([
    ["replyTo", { replyTo: [{ email: "r@x.nl" }] }],
    ["attachments", { attachments: [{ filename: "a.pdf", contentBase64: "AA==" }] }],
    ["templateId", { templateId: "flow.welcome" }],
    ["placeholders", { placeholders: { a: 1 } }],
  ])("refuses %s with UNSUPPORTED_FIELD", (field, extra) => {
    expect(fromRenderedPayload({ ...rendered, ...extra }, "f")).toEqual({
      ok: false,
      errorCode: "UNSUPPORTED_FIELD",
      errorMessage: `Spotler does not support ${field}`,
    });
  });

  it("rejects invalid payloads", () => {
    const { html: _html, ...withoutHtml } = rendered;
    expect(fromRenderedPayload(withoutHtml, "f")).toMatchObject({ ok: false, errorCode: "INVALID_PAYLOAD" });
    expect(fromRenderedPayload({ ...rendered, html: "" }, "f")).toMatchObject({ ok: false, errorCode: "INVALID_PAYLOAD" });
    expect(fromRenderedPayload({ ...rendered, html: 5 }, "f")).toMatchObject({ ok: false, errorCode: "INVALID_PAYLOAD" });
    expect(fromRenderedPayload({ ...rendered, subject: undefined }, "f")).toMatchObject({ ok: false, errorCode: "INVALID_PAYLOAD" });
    expect(fromRenderedPayload({ ...rendered, subject: "a\nBcc: x" }, "f")).toMatchObject({ ok: false, errorCode: "INVALID_PAYLOAD" });
    expect(fromRenderedPayload({ ...rendered, to: [] }, "f")).toMatchObject({ ok: false, errorCode: "INVALID_PAYLOAD" });
    expect(fromRenderedPayload([], "f")).toMatchObject({ ok: false, errorCode: "INVALID_PAYLOAD" });
  });
});

describe("fromActionProperties", () => {
  const props = {
    to: "Jan <jan@example.nl>, piet@example.nl",
    senderEmail: "noreply@gemeente.nl",
    senderName: "Gemeente",
    flowSelector: "flow.welcome",
    subject: "Welkom",
    data: '{"name": "Jan"}',
  };

  it("maps the flat properties", () => {
    expect(fromActionProperties(props)).toEqual({
      ok: true,
      value: {
        flowSelector: "flow.welcome",
        subject: "Welkom",
        sender: { email: "noreply@gemeente.nl", name: "Gemeente" },
        recipients: [
          { email: "jan@example.nl", name: "Jan", type: "TO" },
          { email: "piet@example.nl", type: "TO" },
        ],
        data: { name: "Jan" },
      },
    });
  });

  it("falls back to the default sender when senderEmail is empty", () => {
    const defaultSender = { email: "default@gemeente.nl", name: "Standaard" };
    expect(fromActionProperties({ ...props, senderEmail: "", senderName: "" }, defaultSender)).toMatchObject({
      ok: true,
      value: { sender: defaultSender },
    });
    expect(fromActionProperties({ ...props, senderEmail: "" }, defaultSender)).toMatchObject({
      ok: true,
      value: { sender: { email: "default@gemeente.nl", name: "Gemeente" } },
    });
    expect(fromActionProperties(props, defaultSender)).toMatchObject({
      ok: true,
      value: { sender: { email: "noreply@gemeente.nl", name: "Gemeente" } },
    });
  });

  it("requires a sender when there is no default", () => {
    const result = fromActionProperties({ ...props, senderEmail: undefined });
    expect(result).toMatchObject({ ok: false, errorCode: "INVALID_PAYLOAD" });
  });

  it("requires to, flowSelector and subject", () => {
    for (const key of ["to", "flowSelector", "subject"]) {
      const result = fromActionProperties({ ...props, [key]: "" });
      expect(result).toMatchObject({ ok: false, errorCode: "INVALID_PAYLOAD" });
    }
  });

  it("rejects bad JSON in data", () => {
    const result = fromActionProperties({ ...props, data: "{name: Jan}" });
    expect(result).toMatchObject({ ok: false, errorCode: "INVALID_PAYLOAD" });
    expect((result as { errorMessage: string }).errorMessage).toContain("'data' is not valid JSON");
  });
});

describe("parseData", () => {
  it("accepts objects, JSON object strings and empty values", () => {
    expect(parseData({ a: 1 })).toEqual({ ok: true, value: { a: 1 } });
    expect(parseData('{"a": [1]}')).toEqual({ ok: true, value: { a: [1] } });
    expect(parseData("")).toEqual({ ok: true, value: {} });
    expect(parseData(undefined)).toEqual({ ok: true, value: {} });
  });

  it("rejects JSON that is not an object", () => {
    expect(parseData("[1]")).toMatchObject({ ok: false, errorCode: "INVALID_PAYLOAD" });
    expect(parseData('"x"')).toMatchObject({ ok: false, errorCode: "INVALID_PAYLOAD" });
    expect(parseData(5)).toMatchObject({ ok: false, errorCode: "INVALID_PAYLOAD" });
  });
});
