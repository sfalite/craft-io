/**
 * An empty game: it knows who is in the room and nothing else. There is no world, camera, movement
 * or rules here on purpose, so nothing has to be undone. Everything about the game is yours to
 * decide, `input`, `tickRate` and `maxPlayers` included (llms.txt, sim.ts).
 */

import { defineSim } from '@moddio/sim';

export interface State { players: Record<string, { name: string }> }

export default defineSim({
  name: 'blank',
  version: '1',
  tickRate: 20,
  maxPlayers: 16,
  input: { unused: 'bool' }, // an input needs a field: put the game's own here instead

  init(): State {
    return { players: {} };
  },

  join(state, id, _ctx, info) {
    state.players[id] = { name: info.name };
  },

  leave(state, id) {
    delete state.players[id];
  },

  step() {},
});
