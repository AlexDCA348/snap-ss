/**
 * Tests moteur — node --import tsx scripts/test-engine.mts
 * (ou npx tsx scripts/test-engine.mts)
 */
import {
  computeOngoing,
  currentPower,
  destroyAtLane,
} from '../src/game/abilities.ts';
import {
  createInitialState,
  revealPhaseUntilJamian,
  scoreSnapshot,
} from '../src/game/engine.ts';
import { LOCATIONS } from '../src/game/locations.ts';
import type { CardInstance, GameState, LocationIndex } from '../src/game/types.ts';

let failed = 0;

function assert(cond: unknown, msg: string) {
  if (!cond) {
    failed += 1;
    console.error('FAIL:', msg);
  } else {
    console.log('ok  ', msg);
  }
}

function card(
  uid: string,
  defId: string,
  ownerId: 'player' | 'ai',
  extras: Partial<CardInstance> = {},
): CardInstance {
  return {
    uid,
    defId,
    ownerId,
    basePower: extras.basePower ?? 1,
    revealed: extras.revealed ?? true,
    ...extras,
  };
}

function blankState(): GameState {
  const s = createInitialState({
    playerDeckIds: Array(12).fill('seiya'),
    aiDeckIds: Array(12).fill('seiya'),
  });
  const beach = LOCATIONS.find((l) => l.id === 'beach')!;
  return {
    ...s,
    phase: 'play',
    locations: [beach, beach, beach],
    lanes: [
      { cards: { player: [], ai: [] } },
      { cards: { player: [], ai: [] } },
      { cards: { player: [], ai: [] } },
    ],
    players: {
      player: { ...s.players.player, pending: { 0: [], 1: [], 2: [] }, hand: [] },
      ai: { ...s.players.ai, pending: { 0: [], 1: [], 2: [] }, hand: [] },
    },
  };
}

// 1) Pending card returns to hand if lane fills during reveal
{
  const s = blankState();
  const fillers = [0, 1, 2, 3].map((i) =>
    card(`fill-${i}`, 'seiya', 'player', { basePower: 3 }),
  );
  const pending = card('pend-1', 'hyoga', 'player', {
    revealed: false,
    basePower: 4,
  });
  s.lanes[0].cards.player = fillers;
  s.players.player.pending[0] = [pending];
  const after = revealPhaseUntilJamian(s);
  const stillOnLane = after.lanes[0].cards.player.some((c) => c.uid === 'pend-1');
  const inHand = after.players.player.hand.some((c) => c.uid === 'pend-1');
  const inPending = after.players.player.pending[0].some((c) => c.uid === 'pend-1');
  assert(!stillOnLane, 'pending card is not forced onto a full lane');
  assert(inHand, 'unplaced pending card returns to hand');
  assert(!inPending, 'unplaced pending card is cleared from pending');
}

// 2) Black Andromeda +3 adjacent lane bonus
{
  const s = blankState();
  s.lanes[1].cards.player = [
    card('ba', 'black-andromeda', 'player', { basePower: 1 }),
  ];
  const snap = scoreSnapshot(s);
  assert(snap.lanePower[0].player === 3, 'Andromeda buffs left adjacent lane +3');
  assert(snap.lanePower[1].player === 1, 'Andromeda does not buff her own lane');
  assert(snap.lanePower[2].player === 3, 'Andromeda buffs right adjacent lane +3');
}

// 3) Sagittarius armor merge
{
  const s = blankState();
  s.lanes[0].cards.player = [
    card('ally', 'seiya', 'player', { basePower: 3 }),
  ];
  s.players.player.pending[0] = [
    card('armor', 'sagittarius-armor', 'player', {
      revealed: false,
      basePower: 5,
    }),
  ];
  const after = revealPhaseUntilJamian(s);
  const ally = after.lanes[0].cards.player.find((c) => c.uid === 'ally');
  const armor = after.lanes[0].cards.player.find((c) => c.uid === 'armor');
  assert(
    ally?.basePower === 2 + 5,
    `Sagittarius sets ally to printed power +5 (got ${ally?.basePower})`,
  );
  assert(!armor, 'Sagittarius armor is consumed');
}

// 4) Ongoing cache returns same object for same state
{
  const s = blankState();
  s.lanes[0].cards.player = [card('a', 'athena', 'player', { basePower: 5 })];
  const a = computeOngoing(s);
  const b = computeOngoing(s);
  assert(a === b, 'computeOngoing is memoized per state identity');
}

// 5) Ikki doubles displayed power, not just base
{
  const s = blankState();
  const ikki = card('ikki', 'ikki', 'player', { basePower: 1 });
  s.lanes[0].cards.player = [
    ikki,
    card('shun', 'shun', 'player', { basePower: 2 }),
  ];
  const shown = currentPower(s, ikki);
  assert(shown === 3, `Ikki displayed power with Shun is 3 (got ${shown})`);
  const after = destroyAtLane(s, 0, 'player', (c) => c.uid === 'ikki').state;
  const reborn = after.players.player.hand.find((c) => c.uid === 'ikki');
  assert(
    reborn?.basePower === 6,
    `Ikki rebirth doubles displayed power (got ${reborn?.basePower})`,
  );
}

if (failed > 0) {
  console.error(`\n${failed} test(s) failed`);
  process.exit(1);
}
console.log('\nAll engine tests passed');
