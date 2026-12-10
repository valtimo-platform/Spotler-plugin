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
import { Mailbox, validateMailbox } from "./recipients";

export interface SpotlerConfig {
  clientId: string;
  clientSecret: string;
  accountId: string;
  defaultSender?: Mailbox;
  renderedFlowSelector?: string;
}

const ACCOUNT_ID_PATTERN = /^[A-Za-z0-9._-]+$/;
const MAX_FLOW_SELECTOR_LENGTH = 255;

export function readConfig(configuration: Record<string, unknown> | undefined): Result<SpotlerConfig> {
  const clientId = text(configuration?.clientId);
  const clientSecret = text(configuration?.clientSecret);
  const accountId = text(configuration?.accountId);
  const missing = [
    ["clientId", clientId],
    ["accountId", accountId],
    ["clientSecret", clientSecret],
  ]
    .filter(([, value]) => !value)
    .map(([key]) => key);
  if (missing.length > 0) {
    return failure("INVALID_CONFIGURATION", `Plugin configuration is incomplete: missing ${missing.join(", ")}`);
  }
  if (!ACCOUNT_ID_PATTERN.test(accountId!)) {
    return failure("INVALID_CONFIGURATION", "Plugin configuration is invalid: 'accountId' may only contain letters, digits, '.', '_' and '-'");
  }
  const defaultSender = readDefaultSender(configuration);
  if (!defaultSender.ok) return defaultSender;
  const renderedFlowSelector = text(configuration?.renderedFlowSelector);
  if (renderedFlowSelector && renderedFlowSelector.length > MAX_FLOW_SELECTOR_LENGTH) {
    return failure(
      "INVALID_CONFIGURATION",
      `Plugin configuration is invalid: 'renderedFlowSelector' exceeds ${MAX_FLOW_SELECTOR_LENGTH} characters`
    );
  }
  return success({
    clientId: clientId!,
    clientSecret: clientSecret!,
    accountId: accountId!,
    ...(defaultSender.value ? { defaultSender: defaultSender.value } : {}),
    ...(renderedFlowSelector ? { renderedFlowSelector } : {}),
  });
}

/** Flow for `send-rendered`; optional in the configuration because `send-template` does not need it. */
export function requireRenderedFlowSelector(config: SpotlerConfig): Result<string> {
  if (!config.renderedFlowSelector) {
    return failure(
      "INVALID_CONFIGURATION",
      "Spotler cannot send a rendered mail: set 'renderedFlowSelector' in the plugin configuration to a Flowmailer flow without a template"
    );
  }
  return success(config.renderedFlowSelector);
}

function readDefaultSender(configuration: Record<string, unknown> | undefined): Result<Mailbox | undefined> {
  const email = text(configuration?.defaultSenderEmail);
  const name = text(configuration?.defaultSenderName);
  if (!email) {
    if (name) return failure("INVALID_CONFIGURATION", "Plugin configuration is invalid: 'defaultSenderName' needs 'defaultSenderEmail'");
    return success(undefined);
  }
  const mailbox = validateMailbox(name ? { email, name } : { email }, "defaultSenderEmail");
  if (!mailbox.ok) return failure("INVALID_CONFIGURATION", `Plugin configuration is invalid: ${mailbox.errorMessage}`);
  return mailbox;
}

function text(value: unknown): string | undefined {
  if (typeof value === "number") return String(value);
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}
