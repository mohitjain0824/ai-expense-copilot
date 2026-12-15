import { AzureOpenAI } from 'openai';
import { describe, expect, it } from 'vitest';
import { createAzureClient } from '../src/ai/client.js';
import { parseConfig } from '../src/config.js';

describe('Azure OpenAI client', () => {
  it('names the missing settings', () => {
    expect(() => createAzureClient(parseConfig({}))).toThrow(/AZURE_OPENAI_ENDPOINT/);
  });

  it('builds an AzureOpenAI instance from config', () => {
    const client = createAzureClient(
      parseConfig({
        AZURE_OPENAI_ENDPOINT: 'https://example.openai.azure.com',
        AZURE_OPENAI_API_KEY: 'fake-key',
      }),
    );
    expect(client).toBeInstanceOf(AzureOpenAI);
    expect(client.apiVersion).toBe('2024-10-21');
  });
});
