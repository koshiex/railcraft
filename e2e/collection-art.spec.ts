import { expect, test } from '@playwright/test'

test('the deployed editor can load local item and trace PNGs', async ({ request }) => {
  for (const path of [
    'cone/20000',
    'path/Warrior',
    'relic/101',
    'relic/301-sphere',
    'skill/1001-a2',
    'skill/8008-memoTalent',
  ]) {
    const response = await request.get('/art/' + path + '.png')
    expect(response.status(), path).toBe(200)
    expect(response.headers()['content-type']).toBe('image/png')
    expect((await response.body()).toString('hex', 0, 8)).toBe('89504e470d0a1a0a')
  }
})
