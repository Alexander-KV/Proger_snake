"""Стратегия выживания: оценка доступной области и числа путей отхода."""

from collections import deque

MOVES = {"UP": (0, -1), "DOWN": (0, 1), "LEFT": (-1, 0), "RIGHT": (1, 0)}
REVERSE = {"UP": "DOWN", "DOWN": "UP", "LEFT": "RIGHT", "RIGHT": "LEFT"}


def move(cell, direction):
    dx, dy = MOVES[direction]
    return cell[0] + dx, cell[1] + dy


def board_info(state):
    own = state["self"]
    walls = set(map(tuple, state["obstacles"]))
    poison = set(map(tuple, state["poison"]))
    water = set(map(tuple, state["water"]))
    enemies = set()
    danger = set()
    for snake in state["opponents"]:
        body = list(map(tuple, snake["body"]))
        enemies.update(body)
        target = snake["movement"]["target"]
        if target is not None:
            danger.add(tuple(target))
        else:
            for direction in MOVES:
                if direction != REVERSE[snake["direction"]]:
                    danger.add(move(body[0], direction))
    body = list(map(tuple, own["body"]))
    food = {tuple(item["cell"]): item["kind"] for item in state["food"]}
    shields = {
        tuple(item["cell"]) for item in state["powerups"] if item["kind"] == "shield"
    }
    return body, walls, poison, water, enemies, danger, food, shields


def decide(state, memory):
    own = state["self"]
    allowed = own["allowed_directions"]
    if len(allowed) == 1:
        return {"direction": allowed[0], "memory": memory}

    body, walls, poison, water, enemies, danger, food, shields = board_info(state)
    head = body[0]
    width, height = state["width"], state["height"]
    shield = own["effects"]["shield_ticks"]
    recent = [tuple(cell) for cell in (memory or {}).get("recent", [])][-11:]
    recent.append(head)
    next_memory = {"recent": [list(cell) for cell in recent]}

    def inside(cell):
        return 0 <= cell[0] < width and 0 <= cell[1] < height

    choices = []
    for direction in allowed:
        target = move(head, direction)
        wet = target in water and not shield
        grows = target in food
        blocked = walls | enemies | set(body if wet or grows else body[:-1])
        if not inside(target) or target in blocked or (target in poison and not shield):
            continue
        choices.append((direction, target, blocked | poison, wet))

    if not choices:
        return {"direction": allowed[0], "memory": next_memory}

    safe = [choice for choice in choices if choice[1] not in danger]
    choices = safe or choices

    def rank(choice):
        direction, target, blocked, wet = choice
        area = {target}
        queue = deque([(target, 0)])
        distance = 0
        reward = 0
        while queue and len(area) < 280:
            cell, steps = queue.popleft()
            distance = max(distance, steps)
            if cell in food:
                value = 2 if food[cell] == "gold" else 1
                reward = max(reward, value / (steps + 2))
            if cell in shields:
                reward = max(reward, 1.5 / (steps + 2))
            for step in MOVES:
                nxt = move(cell, step)
                if inside(nxt) and nxt not in blocked and nxt not in area:
                    area.add(nxt)
                    queue.append((nxt, steps + 1))

        exits = sum(
            inside(move(target, step))
            and move(target, step) not in blocked
            and move(target, step) not in danger
            for step in MOVES
            if step != REVERSE[direction]
        )
        # При равной площади предпочитаем несколько выходов и сухие клетки.
        room = min(len(area), max(20, len(body) * 2))
        return (
            room
            + min(distance, 10) * 0.12
            + exits * 2
            + reward * 3
            - 1.5 * wet
            - recent.count(target)
        )

    direction = max(choices, key=rank)[0]
    return {"direction": direction, "memory": next_memory}
