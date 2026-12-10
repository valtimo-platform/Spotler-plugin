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


import type { ActionInput, ActionOutput, ContractCallInput, ContractCallOutput } from "@valtimo/plugin-sdk";
import { Failure, Result } from "./errors";
import { readConfig, requireRenderedFlowSelector, SpotlerConfig } from "./config";
import { fromActionProperties, fromContractPayload, fromRenderedPayload, SendRequest } from "./payload";
import { HttpClient, Logger, sendMail, SendResult } from "./send";

export const MAIL_CONTRACT = "nl.gzac.mail@1";
export const SEND_TEMPLATE = "send-template";
export const SEND_RENDERED = "send-rendered";
export const SEND_MAIL_ACTION = "send-mail";

export interface Dependencies {
  http: HttpClient;
  logger: Logger;
}

export function handleSendMailAction(input: ActionInput, deps: Dependencies): ActionOutput {
  const result = run(input.configuration, (config) => fromActionProperties(input.properties, config.defaultSender), deps, {
    configurationId: input.configurationId,
    processInstanceId: input.processInstanceId,
    activityId: input.activityId,
  });
  if (!result.ok) return { status: "error", errorCode: result.errorCode, errorMessage: result.errorMessage };
  return { status: "completed", result: { messageId: result.value.messageId } };
}

export function handleSendTemplate(input: ContractCallInput, deps: Dependencies): ContractCallOutput {
  return contractCall(input, deps, (config) => fromContractPayload(input.payload, config.defaultSender));
}

export function handleSendRendered(input: ContractCallInput, deps: Dependencies): ContractCallOutput {
  return contractCall(input, deps, (config) => {
    const flowSelector = requireRenderedFlowSelector(config);
    if (!flowSelector.ok) return flowSelector;
    return fromRenderedPayload(input.payload, flowSelector.value, config.defaultSender);
  });
}

function contractCall(
  input: ContractCallInput,
  deps: Dependencies,
  buildRequest: (config: SpotlerConfig) => Result<SendRequest>
): ContractCallOutput {
  const result = run(input.configuration, buildRequest, deps, {
    configurationId: input.configurationId,
    operation: input.operation,
    caller: input.caller?.pluginId,
    reference: referenceOf(input.payload),
  });
  if (!result.ok) return { status: "error", errorCode: result.errorCode, errorMessage: result.errorMessage };
  return { status: "completed", result: { messageId: result.value.messageId } };
}

function run(
  configuration: Record<string, unknown>,
  buildRequest: (config: SpotlerConfig) => Result<SendRequest>,
  deps: Dependencies,
  context: Record<string, unknown>
): Result<SendResult> {
  const config = readConfig(configuration);
  if (!config.ok) return logged(config, deps, context);
  const request = buildRequest(config.value);
  if (!request.ok) return logged(request, deps, context);
  return sendMail(config.value, request.value, deps.http, deps.logger, context);
}

function referenceOf(payload: unknown): string | undefined {
  const reference = (payload as { reference?: unknown } | null)?.reference;
  return typeof reference === "string" ? reference : undefined;
}

function logged(error: Failure, deps: Dependencies, context: Record<string, unknown>): Failure {
  deps.logger.warn("Mail not sent", { ...context, errorCode: error.errorCode, errorMessage: error.errorMessage });
  return error;
}
