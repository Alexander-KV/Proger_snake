import assert from 'node:assert/strict'
import test from 'node:test'
import { cellsBetween, paintCells } from '../src/training/mapDraft.ts'

const saved = {
  id: 8,
  draft: { seed: 33, cleared: false },
  arena: {
    width: 8,
    height: 8,
    obstacles: [],
    water: [[0, 0]],
    food: [],
    poison: [],
    powerups: [],
  },
  reserved: [
    [2, 2],
    [3, 2],
  ],
}

test('перетаскивание охватывает клетки между событиями указателя', () => {
  assert.deepEqual(cellsBetween([1, 0], [5, 0]), [
    [1, 0],
    [2, 0],
    [3, 0],
    [4, 0],
    [5, 0],
  ])
  assert.deepEqual(cellsBetween([3, 3], [0, 0]), [
    [3, 3],
    [2, 2],
    [1, 1],
    [0, 0],
  ])
})

test('кисть заменяет объект, ластик убирает его, seed сохраняется', () => {
  const edited = paintCells(
    saved,
    [
      [0, 0],
      [1, 0],
    ],
    'normal',
  )
  assert.equal(edited.id, null)
  assert.equal(edited.draft.seed, 33)
  assert.deepEqual(edited.draft.objects, [
    { cell: [0, 0], kind: 'normal' },
    { cell: [1, 0], kind: 'normal' },
  ])
  assert.deepEqual(paintCells(edited, [[0, 0]], 'erase').draft.objects, [
    { cell: [1, 0], kind: 'normal' },
  ])
  assert.deepEqual(saved.arena.water, [[0, 0]])
})

test('кисть пропускает зарезервированные и внешние клетки', () => {
  assert.equal(
    paintCells(
      saved,
      [
        [2, 2],
        [3, 2],
        [8, 0],
      ],
      'obstacle',
    ),
    saved,
  )
})
