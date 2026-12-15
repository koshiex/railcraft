// Public report slots are stable. Reuses of an empty slot add to its
// appearance count, while a surviving summon retains its original AV.
// A pool may contain more identities than the four concurrent side slots.
export const retinues = {
  5023010: { kind: 'joy', pool: [5023011, 5023011, 5023012, 5023012, 5023012, 5023012], escort: true },
  5023011: { kind: 'joy', pool: [5023012, 5023012], escort: true },
  3014020: { kind: 'tombs', pool: Array(4).fill(3012030), escort: true },
  4013010: { kind: 'warriors', pool: Array(4).fill(4012010), escort: true },
  4034010: {
    kind: 'vessels',
    pool: [403202001, 403202002, 403202003].flatMap((id) => Array(4).fill(id)),
    escort: true,
    reactive: true,
  },
  4033030: { kind: 'archers', pool: Array(4).fill(403205002), escort: true },
  2024010: { kind: 'branches', pool: [2022070, 2022080, 2022070, 2022080], limit: 1, delayParams: true },
  1014010: { kind: 'arm', pool: [1012040], delays: [0] },
  1005010: { kind: 'storyLances', pool: [1002013, 1002014], replace: true, delayParams: true },
  8015021: { kind: 'lotus', pool: [8012202, 8012202], delayParams: true },
  8015020: { kind: 'lotus', pool: [8012200, 8012200], delays: [0.5, 1] },
  1005012: { kind: 'lances', pool: [1002017, 1002018], replace: true, delayParams: true },
  2013010: { kind: 'fish', pool: Array(4).fill(2012010), limit: 2 },
  1003010: { kind: 'soldiers', pool: Array(4).fill(1002040), escort: true },
  4053020: { kind: 'brood', pool: Array(4).fill(4052020), escort: true },
  4053010: { kind: 'foam', pool: Array(4).fill(4052010), escort: true },
  8033020: { kind: 'beacons', pool: Array(4).fill(8032040), escort: true },
  402301001: { kind: 'eagles', pool: Array(4).fill(402201001), escort: true },
  3003020: { kind: 'hounds', pool: Array(4).fill(3002030), escort: true },
  3025010: { kind: 'choir', pool: Array(4).fill(3022010), delays: [1.5, 1.75, 2, 2.25] },
  3024010: { kind: 'statues', pool: [...Array(4).fill(3021020), 3021030, 3021040] },
  1004020: { kind: 'guards', pool: [...Array(4).fill(1002030), ...Array(4).fill(1002050)] },
}
