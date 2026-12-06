def championship_standings(
    players: list[dict], rounds: list[dict]
) -> tuple[list[dict], list[int]]:
    standings = {
        player["id"]: {
            "id": player["id"],
            "name": player["name"],
            "place": None,
            "points": 0,
            "score": 0,
            "wins": 0,
            "eliminations": 0,
            "skipped": 0,
        }
        for player in players
    }
    for played_round in rounds:
        for skipped in played_round["skipped"]:
            standings[skipped["id"]]["skipped"] += 1
        if played_round.get("finish_reason") == "not_enough_algorithms":
            continue

        winners = set(played_round["winners"])
        for result in played_round["results"]:
            row = standings[result["id"]]
            won = result["id"] in winners
            row["points"] += 3 if won else 1
            row["score"] += result["score"]
            row["wins"] += int(won)
            row["eliminations"] += int(not result["alive"])

    rows = sorted(
        standings.values(), key=lambda row: (-row["points"], -row["score"], row["id"])
    )
    previous_rank = None
    place = 0
    for index, row in enumerate(rows, 1):
        if not row["points"]:
            break
        rank = (row["points"], row["score"])
        if rank != previous_rank:
            place = index
            previous_rank = rank
        row["place"] = place
    return rows, [row["id"] for row in rows if row["place"] == 1]
