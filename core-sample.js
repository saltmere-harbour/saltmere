// A made-up shift worker's week. Nobody real.
import { addDays } from './core-rules.js';

const week = [
  ['Early shift', '06:00', 600, 'work', [1, 2, 3], true],
  ['Late shift', '13:00', 600, 'work', [5, 6], true],
  ['Walk the dog', '16:45', 30, 'player', [1, 2, 3, 4], false],
  ['Walk the dog', '10:00', 45, 'player', [0, 5, 6], false],
  ['Supper', '18:15', 45, 'player', [0, 1, 2, 3, 4], false],
  ['Laundry', null, null, 'player', [4], false],
  ['Batch of soup for the week', '14:00', 90, 'player', [0], false],
];

export function sampleWeek(today, tag) {
  const from = addDays(today, -7);
  const items = week.map(([title, time, mins, module, days, pinned], n) => ({
    id: `${tag}-${n + 1}`, title, time, mins, module, pinned, repeat: { type: 'weekly', days }, from, until: null,
  }));
  const dentist = addDays(today, 3);
  items.push({ id: `${tag}-dentist`, title: 'Dentist', time: '11:30', mins: 45, module: 'player', pinned: true,
    repeat: { type: 'once', day: dentist }, from: dentist, until: null });
  const facts = [
    { day: addDays(today, -1), time: '20:00', kind: 'done', title: 'Fixed the gate latch', data: { note: 'It holds. For now.' } },
    { day: addDays(today, -2), time: '19:30', kind: 'done', title: 'Called the ferry office' },
    { day: addDays(today, -3), time: null, kind: 'measure', title: 'Drove 18 km', data: { km: 18 } },
  ];
  return { from, items, facts };
}
