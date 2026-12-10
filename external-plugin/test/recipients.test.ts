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
import { maskEmail, parseMailbox, parseRecipientField, splitAddresses, typed } from "../src/recipients";

describe("parseRecipientField", () => {
  it("parses a comma-separated list with names", () => {
    const result = parseRecipientField('a@x.nl, B <b@y.nl>, "Doe, J" <c@z.nl>', "to");
    expect(result).toEqual({
      ok: true,
      value: [{ email: "a@x.nl" }, { email: "b@y.nl", name: "B" }, { email: "c@z.nl", name: "Doe, J" }],
    });
  });

  it("accepts semicolons, a JSON array and a list from a process variable", () => {
    expect(parseRecipientField("a@x.nl; b@y.nl", "to")).toMatchObject({ ok: true, value: [{ email: "a@x.nl" }, { email: "b@y.nl" }] });
    expect(parseRecipientField('["a@x.nl", "B <b@y.nl>"]', "to")).toMatchObject({
      ok: true,
      value: [{ email: "a@x.nl" }, { email: "b@y.nl", name: "B" }],
    });
    expect(parseRecipientField(["a@x.nl", "b@y.nl"], "cc")).toMatchObject({ ok: true, value: [{}, {}] });
  });

  it("treats empty and missing values as no recipients", () => {
    expect(parseRecipientField(undefined, "cc")).toEqual({ ok: true, value: [] });
    expect(parseRecipientField("  ", "cc")).toEqual({ ok: true, value: [] });
    expect(parseRecipientField(" , ", "cc")).toEqual({ ok: true, value: [] });
  });

  it("rejects invalid addresses with a masked address", () => {
    const result = parseRecipientField("jan.jansen@example", "to");
    expect(result).toEqual({
      ok: false,
      errorCode: "INVALID_PAYLOAD",
      errorMessage: "Invalid email address in 'to': 'j***@example'",
    });
  });

  it("rejects control characters, bad JSON and non-strings", () => {
    expect(parseRecipientField("a@x.nl\r\nBcc: evil@x.nl", "to")).toMatchObject({ ok: false, errorCode: "INVALID_PAYLOAD" });
    expect(parseRecipientField("[a@x.nl", "to")).toMatchObject({ ok: false, errorCode: "INVALID_PAYLOAD" });
    expect(parseRecipientField(42, "to")).toMatchObject({ ok: false, errorCode: "INVALID_PAYLOAD" });
    expect(parseRecipientField([1], "to")).toMatchObject({ ok: false, errorCode: "INVALID_PAYLOAD" });
  });
});

describe("splitAddresses / parseMailbox", () => {
  it("does not split inside quotes or angle brackets", () => {
    expect(splitAddresses('"A, B" <a@x.nl>, <b,c@y.nl>')).toEqual(['"A, B" <a@x.nl>', "<b,c@y.nl>"]);
  });

  it("drops an empty display name", () => {
    expect(parseMailbox("<a@x.nl>")).toEqual({ email: "a@x.nl" });
  });
});

describe("typed", () => {
  it("keeps the order to, cc, bcc and tags each recipient", () => {
    const result = typed([{ email: "a@x.nl" }], [{ email: "b@x.nl" }], [{ email: "c@x.nl" }]);
    expect(result).toEqual({
      ok: true,
      value: [
        { email: "a@x.nl", type: "TO" },
        { email: "b@x.nl", type: "CC" },
        { email: "c@x.nl", type: "BCC" },
      ],
    });
  });

  it("requires a to recipient", () => {
    expect(typed([], [{ email: "b@x.nl" }], [])).toMatchObject({ ok: false, errorCode: "INVALID_PAYLOAD" });
  });

  it("caps the total number of recipients", () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ email: `u${i}@x.nl` }));
    expect(typed(many, many, [])).toMatchObject({ ok: false, errorCode: "INVALID_PAYLOAD" });
  });
});

describe("maskEmail", () => {
  it("hides the local part", () => {
    expect(maskEmail("jan@example.nl")).toBe("j***@example.nl");
    expect(maskEmail("nope")).toBe("n***");
  });
});
