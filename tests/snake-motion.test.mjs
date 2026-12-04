import assert from 'node:assert/strict'
import test from 'node:test'
import {
  frameProgress,
  pathAt,
  updateMotion,
} from '../src/arena/snakeMotion.ts'

function snake(body, head = body[0] ?? null, id = 1) {
  return { id, head, body }
}

function snapshot(previous, tick, now, snakes, options = {}) {
  return updateMotion(previous, {
    tick,
    now,
    snakes,
    animate: true,
    ...options,
  })
}

function path(frame, now, id = 1) {
  return pathAt(frame.snakes.get(id), frameProgress(frame, now)).map((point) =>
    point.map((value) => Number(value.toFixed(5))),
  )
}

test('голова и хвост смещаются в пределах прямого такта', () => {
  const first = snapshot(undefined, 0, 0, [
    snake([
      [2, 2],
      [1, 2],
      [0, 2],
    ]),
  ])
  const next = snapshot(first, 1, 250, [
    snake([
      [3, 2],
      [2, 2],
      [1, 2],
    ]),
  ])

  assert.deepEqual(path(next, 375), [
    [2.5, 2],
    [2, 2],
    [1, 2],
    [0.5, 2],
  ])
  assert.deepEqual(path(next, 1500), [
    [3, 2],
    [2, 2],
    [1, 2],
  ])
})

test('ранний снимок с поворотом продолжает движение через общую клетку', () => {
  const first = snapshot(undefined, 0, 0, [
    snake([
      [2, 2],
      [1, 2],
      [0, 2],
    ]),
  ])
  const straight = snapshot(first, 1, 250, [
    snake([
      [3, 2],
      [2, 2],
      [1, 2],
    ]),
  ])
  const turn = snapshot(straight, 2, 350, [
    snake([
      [3, 3],
      [3, 2],
      [2, 2],
    ]),
  ])

  assert.deepEqual(path(turn, 350), path(straight, 350))
  assert.deepEqual(path(turn, 420), [
    [3, 2.52],
    [3, 2],
    [2, 2],
    [1.52, 2],
  ])
  assert.deepEqual(path(turn, 450), [
    [3, 3],
    [3, 2],
    [2, 2],
  ])
})

test('при росте хвост остаётся на месте, при яде проходит прежний поворот', () => {
  const body = [
    [3, 2],
    [2, 2],
    [2, 1],
    [1, 1],
  ]
  const first = snapshot(undefined, 0, 0, [snake(body)])
  const grown = snapshot(first, 1, 200, [snake([[4, 2], ...body])])
  const shrunk = snapshot(first, 1, 200, [
    snake([
      [4, 2],
      [3, 2],
      [2, 2],
    ]),
  ])

  assert.deepEqual(path(grown, 300).at(-1), [1, 1])
  assert.deepEqual(path(grown, 400), [[4, 2], ...body])
  assert.deepEqual(path(shrunk, 250).at(-1), [1.5, 1])
  assert.deepEqual(path(shrunk, 350).at(-1), [2, 1.5])
  assert.deepEqual(path(shrunk, 400), [
    [4, 2],
    [3, 2],
    [2, 2],
  ])
})

test('на водном полушаге движется голова, тело следует после завершения шага', () => {
  const body = [
    [3, 2],
    [2, 2],
    [1, 2],
  ]
  const first = snapshot(undefined, 0, 0, [snake(body)])
  const water = snapshot(first, 1, 240, [snake(body, [3.5, 2])])
  const complete = snapshot(water, 2, 480, [
    snake([
      [4, 2],
      [3, 2],
      [2, 2],
    ]),
  ])

  assert.deepEqual(path(water, 360), [[3.25, 2], ...body])
  assert.deepEqual(path(water, 480), [[3.5, 2], ...body])
  assert.deepEqual(path(complete, 600), [
    [3.75, 2],
    [3.5, 2],
    [3, 2],
    [2, 2],
    [1.5, 2],
  ])
})

test('змейка исчезает при гибели, а новая появляется на своём месте', () => {
  const first = snapshot(undefined, 0, 0, [
    snake([
      [2, 2],
      [1, 2],
    ]),
  ])
  const body = [
    [6, 6],
    [6, 5],
  ]
  const next = snapshot(first, 1, 250, [snake([]), snake(body, body[0], 2)])

  assert.equal(next.snakes.has(1), false)
  assert.deepEqual(path(next, 250, 2), body)
})

test('ускорение сохраняет показанную позицию и сокращает остаток перехода', () => {
  const first = snapshot(
    undefined,
    0,
    0,
    [
      snake([
        [2, 2],
        [1, 2],
      ]),
    ],
    { tickInterval: 320 },
  )
  const body = [
    [3, 2],
    [2, 2],
  ]
  const next = snapshot(first, 1, 360, [snake(body)], { tickInterval: 320 })
  const faster = snapshot(next, 1, 450, [snake(body)], { tickInterval: 80 })

  assert.deepEqual(path(faster, 450), path(next, 450))
  assert.deepEqual(path(faster, 520), body)
  assert.notDeepEqual(path(next, 520), body)
  assert.deepEqual(path(faster, 5000), body)
})

test('пропуск тактов и отключение движения сразу показывают снимок', () => {
  const first = snapshot(undefined, 0, 0, [
    snake([
      [2, 2],
      [1, 2],
    ]),
  ])
  const body = [
    [3, 2],
    [2, 2],
  ]
  const next = snapshot(first, 1, 250, [snake(body)])
  const latest = [
    [5, 3],
    [5, 2],
  ]
  const skipped = snapshot(next, 4, 300, [snake(latest)])
  const reduced = snapshot(next, 1, 300, [snake(body)], { animate: false })

  assert.deepEqual(path(skipped, 300), latest)
  assert.deepEqual(path(reduced, 300), body)
  assert.deepEqual(path(snapshot(reduced, 1, 320, [snake(body)]), 320), body)
})
