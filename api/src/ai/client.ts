import { AzureOpenAI } from 'openai';
import { loadConfig, type Config } from '../config.js';

export function createAzureClient(config: Config): AzureOpenAI {
  const required = ['AZURE_OPENAI_ENDPOINT', 'AZURE_OPENAI_API_KEY', 'AZURE_OPENAI_API_VERSION'] as const;
  const missing = required.filter((key) => !config[key]);
  if (missing.length) {
    throw new Error(`Missing in api/.env: ${missing.join(', ')}`);
  }
  return new AzureOpenAI({
    endpoint: config.AZURE_OPENAI_ENDPOINT,
    apiKey: config.AZURE_OPENAI_API_KEY,
    apiVersion: config.AZURE_OPENAI_API_VERSION,
  });
}

let shared: AzureOpenAI | undefined;

/**
 * The one Azure OpenAI client for the API, built on first use so the server can start
 * without credentials. Pass a deployment name from config as `model` on each call.
 */
export function getAzureClient(): AzureOpenAI {
  shared ??= createAzureClient(loadConfig());
  return shared;
}
