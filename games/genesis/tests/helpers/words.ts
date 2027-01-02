// words that can hurt say what they would do and wait for a second Enter (god/freeform-ask.ts): the tests that mean them press it
import type { Sim } from '../../src/sim/sim.ts';
import type { Command, CommandResult } from '../../src/sim/types.ts';

export function sayTwice(sim: Sim, text: string): CommandResult {
  const r = sim.applyNow({ k: 'freeform', text } as Command);
  return r.ask ? sim.applyNow({ k: 'freeform', text, sure: r.ask } as Command) : r;
}
