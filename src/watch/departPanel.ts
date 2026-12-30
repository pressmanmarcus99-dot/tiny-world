// The timetable at a station, ferry dock or airport desk: what leaves next, where it goes, what it costs. Plain data like travelPanels.ts.
import type { World } from '../world/world';
import { clock, departures, type VKind } from '../world/transit';
import type { TPanel } from './travelPanels';

const WORD: Record<VKind, string> = { train: 'TRAINS', ferry: 'FERRIES', plane: 'FLIGHTS' };
const HOW: Record<VKind, string> = {
  train: 'Board at the platform: walk out of the station to the train, or press the button when one is boarding. Trains stop for about a minute.',
  ferry: 'Ferries wait at the pier for two minutes. The crossing takes as long as the sea is wide.',
  plane: 'Planes wait on the runway for two and a half minutes, then roll, lift off and fly the whole way. You see the country from the window.',
};
/** The next departures from one settlement's terminal of one kind. `money` greys out what you cannot afford. */
export function departPanel(w: World, sid: number, kind: VKind, t: number, money: number, title?: string): TPanel {
  const s = w.settlements[sid];
  const list = departures(w, sid, kind, t).slice(0, 8);
  const buttons: TPanel['buttons'] = list.map((d) => {
    const to = w.settlements[d.to];
    const when = d.boarding ? `BOARDING NOW (${clock(d.in)} left)` : `leaves in ${clock(d.in)}`;
    const label = `${to.name} (${to.kind})  ·  ${d.km.toFixed(1)} km  ·  ${d.minutes} min  ·  $${d.fare}  ·  ${when}`;
    return { id: `board:${d.key}`, label: d.boarding ? label : `${label}  ·  wait here`, cls: d.boarding ? 'go' : undefined, disabled: !d.boarding || d.in < 4 || money < d.fare };
  });
  const others = (['train', 'ferry', 'plane'] as VKind[]).filter((k) => k !== kind && departures(w, sid, k, t).length > 0).map((k) => (k === 'plane' ? 'flights from its airport' : k === 'ferry' ? 'the ferry from its dock' : 'trains from its station'));
  if (!list.length) buttons.push({ id: 'noop', label: `${s.name} has no ${kind} service.${others.length ? ` You can leave by ${others.join(' or ')}, or drive out on the highway.` : ' You can leave by the highway.'}`, disabled: true });
  buttons.push({ id: 'close', label: 'Leave' });
  return { id: `travel:depart:${kind}`, title: `${title ?? s.name.toUpperCase()}  ·  ${WORD[kind]}`, lines: [HOW[kind], `You have $${Math.floor(money)}. The fare is charged when you board.`], buttons };
}
