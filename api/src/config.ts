import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const configSchema = z.object({
  AZURE_OPENAI_ENDPOINT: z.string().default(''),
  AZURE_OPENAI_API_KEY: z.string().default(''),
  AZURE_OPENAI_API_VERSION: z.string().default('2024-10-21'),
  AZURE_OPENAI_CHAT_DEPLOYMENT: z.string().default(''),
  AZURE_OPENAI_MINI_DEPLOYMENT: z.string().default(''),
  MONGODB_URI: z.string().default(''),
  PILOT_PASSCODE: z.string().default(''),
  WEB_ORIGIN: z.url().default('http://localhost:4200'),
  PORT: z.coerce.number().int().positive().default(3000),
});

export type Config = z.infer<typeof configSchema>;

export function parseConfig(env: NodeJS.ProcessEnv): Config {
  return configSchema.parse(env);
}

export function loadConfig(): Config {
  // Resolves to api/.env from both src/ and dist/, whatever the working directory.
  dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)), quiet: true });
  return parseConfig(process.env);
}
