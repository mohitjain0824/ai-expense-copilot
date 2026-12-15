/**
 * Asks the real CHAT deployment the four suggested questions and checks the numbers.
 * Needs api/.env and the three sample statements uploaded. It only reads the database.
 */
import type { AddressInfo } from 'node:net';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';

const CASES = [
  { question: 'How much did I spend on food in November?', expected: ['14,767'] },
  { question: 'Compare October and November', expected: ['54,727'] },
  { question: 'Top 5 merchants in November', expected: ['Amazon', '10,249'] },
  { question: 'Show my Swiggy orders in November', expected: ['5,900'] },
];

const config = loadConfig();
await mongoose.connect(config.MONGODB_URI);

const server = createApp(config).listen(0);
const { port } = server.address() as AddressInfo;

async function ask(question: string) {
  const res = await fetch(`http://localhost:${port}/api/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-pilot-passcode': config.PILOT_PASSCODE },
    body: JSON.stringify({ messages: [{ role: 'user', content: question }] }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);

  const events = (await res.text())
    .split('\n\n')
    .filter(Boolean)
    .map((block) => {
      const [event = '', data = ''] = block.split('\n');
      return {
        event: event.slice('event: '.length),
        data: JSON.parse(data.slice('data: '.length)) as Record<string, unknown>,
      };
    });
  return {
    answer: events.map((e) => (e.event === 'token' ? e.data['text'] : '')).join(''),
    tools: events
      .filter((e) => e.event === 'tool_start')
      .map((e) => `${e.data['name']} ${JSON.stringify(e.data['args'])}`),
    finished: events.at(-1)?.event === 'done',
  };
}

let failures = 0;
try {
  for (const { question, expected } of CASES) {
    const { answer, tools, finished } = await ask(question);
    // A number must stand alone: 5,900 is not found inside 15,900.
    const missing = expected.filter((text) => !new RegExp(`(?<![\\d,])${text}(?!,?\\d)`).test(answer));
    const problems = [
      ...missing.map((text) => `missing ${text}`),
      ...(tools.length ? [] : ['no tool was called']),
      ...(finished ? [] : ['the stream did not end with done']),
    ];
    if (problems.length) failures++;
    console.log(`\n${problems.length ? 'FAIL' : 'PASS'}  ${question}`);
    console.log(`      tools: ${tools.join('; ')}`);
    if (problems.length) console.log(`      ${problems.join(', ')}\n${answer}`);
  }
} finally {
  server.close();
  await mongoose.disconnect();
}

console.log(`\n${CASES.length - failures}/${CASES.length} passed`);
process.exitCode = failures ? 1 : 0;
