// AvatarServantConfig, revision recorded by tools/verify-attacks.mjs.
// Netherwing and Demiurge are unselectable even in an area attack.
// Both Remembrance Trailblazer forms use ServantID 18007.
const mem = { id: '18007', name: 'Мемо', kind: 'mem', aggro: 100 }
export const spirits = {
  1402: { id: '11402', name: 'Швея', kind: 'garmentmaker', aggro: 125 },
  8007: mem,
  8008: mem,
  1409: { id: '11409', name: 'Ика', kind: 'ica', aggro: 100 },
  1413: { id: '11413', name: 'Тьмуша', kind: 'evey', aggro: 125, bonus: 3 },
  1512: { id: '11512', name: 'Музыкант ясного неба', kind: 'songbirds', aggro: 100 },
}

const names = Object.fromEntries(Object.values(spirits).map((s) => [s.id, s.name]))
export function spiritName(id) {
  return names[id]
}
