from backend.championship import championship_standings


def players(*ids):
    return [{"id": id, "name": f"Команда {id}"} for id in ids]


def outcome(winners, results, skipped=()):
    return {
        "winners": winners,
        "results": [
            {"id": id, "score": score, "alive": alive} for id, score, alive in results
        ],
        "skipped": players(*skipped),
    }


def test_standings_count_shared_wins_scores_eliminations_and_missed_rounds():
    roster = players(3, 1, 4, 2)
    rounds = [
        outcome([1], [(1, 50, False), (2, 20, True)], skipped=(3, 4)),
        outcome([2, 3], [(2, 20, True), (3, 30, True), (1, 10, False)], skipped=(4,)),
        outcome([], [], skipped=(2, 3, 4)) | {"finish_reason": "not_enough_algorithms"},
    ]

    standings, winners = championship_standings(roster, rounds)

    assert winners == [1]
    expected = [
        # id, место, очки чемпионата, игровые очки, победы, гибели, пропуски.
        (1, 1, 4, 60, 1, 2, 0),
        (2, 2, 4, 40, 1, 0, 1),
        (3, 3, 3, 30, 1, 0, 2),
        (4, None, 0, 0, 0, 0, 3),
    ]
    assert standings == [
        {
            "id": id,
            "name": f"Команда {id}",
            "place": place,
            "points": points,
            "score": score,
            "wins": wins,
            "eliminations": eliminations,
            "skipped": skipped,
        }
        for id, place, points, score, wins, eliminations, skipped in expected
    ]


def test_tied_leaders_share_first_place_despite_different_eliminations():
    rounds = [
        outcome([3], [(3, 30, True), (1, 0, False), (2, 40, False)]),
        outcome([1], [(1, 30, True), (3, 0, True), (2, 40, False)]),
    ]

    standings, winners = championship_standings(players(3, 2, 1), rounds)

    assert winners == [1, 3]
    assert [(row["id"], row["place"]) for row in standings] == [(1, 1), (3, 1), (2, 3)]


def test_played_round_without_a_winner_counts_for_every_participant():
    dead_round = outcome([], [(1, 0, False), (2, 10, False)])

    standings, winners = championship_standings(players(1, 2), [dead_round])

    assert winners == [2]
    assert [
        (row["id"], row["points"], row["wins"], row["eliminations"])
        for row in standings
    ] == [
        (2, 1, 0, 1),
        (1, 1, 0, 1),
    ]


def test_unplayed_round_has_no_championship_winners():
    missed_round = outcome([], [], skipped=(2,)) | {
        "finish_reason": "not_enough_algorithms"
    }

    standings, winners = championship_standings(players(2, 1), [missed_round])

    assert winners == []
    assert [
        (row["id"], row["place"], row["points"], row["skipped"]) for row in standings
    ] == [
        (1, None, 0, 0),
        (2, None, 0, 1),
    ]
