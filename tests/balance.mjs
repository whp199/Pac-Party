// SPDX-License-Identifier: AGPL-3.0-or-later
// How hard is the game? Lets the bot play every stage many times and prints a table.
//
//   node tests/balance.mjs [runs per stage, 96] [endless parties, 40]
//
// "casual" keeps forgetting the gloomies over the sweets, "careful" seldom does. A person plays
// somewhere between the two. line: every friend in line at the end; safe: no heart lost.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const runs = Number(process.argv[2] ?? 96);
const parties = Number(process.argv[3] ?? 40);

const server = await createServer({
  root, configFile: false, logLevel: 'error', appType: 'custom', optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, hmr: false, watch: null, ws: false },
});
try {
  const { Sim } = await server.ssrLoadModule('/src/sim/sim.ts');
  const { Bot, CASUAL, CAREFUL } = await server.ssrLoadModule('/src/sim/bot.ts');
  const { TOUR, endlessStage } = await server.ssrLoadModule('/src/sim/stages.ts');
  const { CHAR_IDS } = await server.ssrLoadModule('/src/core/types.ts');

  const play = (mode, stage, seed, style, carry) => {
    const { theme, maze, tuning } = stage;
    const sim = new Sim({ mode, theme, maze, tuning, players: [{ char: CHAR_IDS[seed % CHAR_IDS.length] }], seed, ...carry });
    const bot = new Bot(seed, style);
    const s = sim.state;
    let bumps = 0;
    for (let k = 0; k < 60 * 400 && s.phase !== 'clear' && s.phase !== 'over'; k++) {
      sim.step([bot.input(s, 0)]);
      for (const e of sim.drainEvents()) if (e.type === 'friendLost') bumps++;
    }
    return { s, bumps };
  };

  const pad = (v, n) => String(v).padStart(n);
  for (const [name, style] of [['casual', CASUAL], ['careful', CAREFUL]]) {
    console.log(`\n${name.padEnd(24)} clear  lost bumps  time  line  safe hearts  score`);
    for (const stage of TOUR) {
      const sum = { clear: 0, lost: 0, bumps: 0, time: 0, line: 0, safe: 0, hearts: 0, score: 0 };
      for (let seed = 0; seed < runs; seed++) {
        const { s, bumps } = play('tour', stage, seed, style, { hearts: 3, score: 0 });
        sum.lost += s.heartsLost;
        sum.bumps += bumps;
        if (s.phase !== 'clear') continue;
        sum.clear++;
        sum.time += s.time;
        sum.hearts += s.hearts;
        sum.score += s.score;
        if (s.friends.every((f) => f.status === 'follow')) sum.line++;
        if (s.heartsLost === 0) sum.safe++;
      }
      const part = (v) => pad(Math.round((v / runs) * 100), 5);
      const won = Math.max(1, sum.clear);
      console.log(`${stage.id}  ${stage.name.padEnd(18)}${part(sum.clear)}%${pad((sum.lost / runs).toFixed(1), 6)}${pad((sum.bumps / runs).toFixed(1), 6)}${pad((sum.time / won).toFixed(0), 5)}s${part(sum.line)}%${part(sum.safe)}%${pad((sum.hearts / won).toFixed(1), 7)}${pad(Math.round(sum.score / won), 7)}`);
    }
    const reached = [];
    for (let seed = 0; seed < parties; seed++) {
      let carry = { hearts: 3, score: 0 };
      let n = 0;
      for (; n < 60; n++) {
        const { s } = play('endless', endlessStage(n, seed), seed, style, carry);
        if (s.phase !== 'clear') break;
        carry = { hearts: s.hearts, score: s.score };
      }
      reached.push(n);
    }
    reached.sort((a, b) => a - b);
    console.log(`endless, mazes cleared: median ${reached[parties >> 1]}, best ${reached.at(-1)}, worst ${reached[0]}`);
  }
} finally {
  await server.close();
}
