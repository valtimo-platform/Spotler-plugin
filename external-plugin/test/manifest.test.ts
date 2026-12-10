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
import manifest from "../manifest.json";

describe("manifest", () => {
  const operations = manifest.provides.find((it) => it.contract === "nl.gzac.mail@1")!.operations;

  it("provides send-rendered and send-template", () => {
    expect(operations.map((it) => it.key).sort()).toEqual(["send-rendered", "send-template"]);
    const rendered = operations.find((it) => it.key === "send-rendered")!;
    expect(rendered.input.required).toEqual(["to", "subject"]);
    expect(rendered.outputs).toEqual(["messageId"]);
  });

  it("translates the rendered flow selector and the operation titles in en and nl", () => {
    expect(manifest.configurationSchema.properties.renderedFlowSelector).toMatchObject({ type: "string" });
    expect(manifest.configurationSchema.required).not.toContain("renderedFlowSelector");
    for (const bucket of [manifest.translations.en, manifest.translations.nl] as Record<string, string>[]) {
      for (const key of [
        "config.renderedFlowSelector.label",
        "config.renderedFlowSelector.tooltip",
        "contracts.nl.gzac.mail@1.operations.send-rendered.title",
        "contracts.nl.gzac.mail@1.operations.send-template.title",
      ]) {
        expect(bucket[key], key).toBeTruthy();
      }
    }
  });
});
