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


export type ErrorCode =
  | "UNSUPPORTED_FIELD"
  | "INVALID_PAYLOAD"
  | "INVALID_CONFIGURATION"
  | "PROVIDER_AUTH_FAILED"
  | "PROVIDER_REJECTED"
  | "PROVIDER_UNAVAILABLE";

export interface Failure {
  ok: false;
  errorCode: ErrorCode;
  errorMessage: string;
}

export interface Success<T> {
  ok: true;
  value: T;
}

export type Result<T> = Success<T> | Failure;

export function success<T>(value: T): Success<T> {
  return { ok: true, value };
}

export function failure(errorCode: ErrorCode, errorMessage: string): Failure {
  return { ok: false, errorCode, errorMessage };
}

export function unsupported(field: string): Failure {
  return failure("UNSUPPORTED_FIELD", `Spotler does not support ${field}`);
}
