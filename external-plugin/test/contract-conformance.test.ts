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

import { runMailConformance, runMailProvidesCheck } from "@valtimo/plugin-contracts/testing";
import type { ContractCallInput } from "@valtimo/plugin-sdk";
import { describe } from "vitest";
import manifest from "../manifest.json";
import { TOKEN_URL } from "../src/flowmailer";
import { Dependencies, handleSendRendered, handleSendTemplate } from "../src/handlers";
import { created, recordingLogger, tokenOk } from "./fixtures";

const configuration = {
  clientId: "client-1",
  clientSecret: "secret",
  accountId: "520",
  defaultSenderEmail: "noreply@example.com",
  renderedFlowSelector: "flow.rendered",
};

const deps = (): Dependencies => ({
  http: (request) => (request.url === TOKEN_URL ? tokenOk : created("id-1")),
  logger: recordingLogger().logger,
});

const input = (operation: string, payload: unknown) =>
  ({
    contract: "nl.gzac.mail@1",
    operation,
    configurationId: "c1",
    configuration,
    caller: { pluginId: "ritense.mail", version: "1.1.0", configurationId: "c2" },
    payload,
  }) as ContractCallInput;

describe("nl.gzac.mail@1", () => {
  runMailProvidesCheck(manifest);

  runMailConformance({
    operation: "send-rendered",
    // Flowmailer's submit API has no reply-to or attachments in this plugin.
    capabilities: ["multipleTo", "cc", "bcc", "from", "html", "text", "htmlAndText"],
    call: (payload) => handleSendRendered(input("send-rendered", payload), deps()),
  });

  runMailConformance({
    operation: "send-template",
    capabilities: ["multipleTo", "cc", "bcc", "from", "subject", "placeholders", "structuredPlaceholders"],
    call: (payload) => handleSendTemplate(input("send-template", payload), deps()),
  });
});
