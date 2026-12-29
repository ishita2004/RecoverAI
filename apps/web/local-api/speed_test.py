"""How fast does the API answer when many people work at the same time? PROPOSED by role A. Use a copy, not your real cases:

  set RATE_LIMITS=off, API_PORT=8010 and DATA_DIR to another folder, start server.py, then: python speed_test.py http://127.0.0.1:8010

Each pretend person opens the queue, then a case with everything the page loads at once, and then reads for one second. It only reads."""

import asyncio
import os
import random
import sys
import time
from concurrent.futures import ProcessPoolExecutor

import httpx

from guard import percentile

PAGE = ("", "/proposals", "/events", "/activity", "/insights", "/papers", "/valuation", "/next")
PEOPLE = ("U-1", "U-2", "U-3", "U-4", "U-5")


async def person(client: httpx.AsyncClient, number: int, cases: list[str], end: float, seen: list[tuple[str, float, int]]) -> None:
    dice, headers = random.Random(number), {"Authorization": f"Bearer mock-{PEOPLE[number % len(PEOPLE)]}"}

    async def ask(name: str, path: str) -> None:
        start = time.perf_counter()
        try:
            status = (await client.get(path, headers=headers)).status_code
        except httpx.HTTPError:
            status = 0
        seen.append((name, (time.perf_counter() - start) * 1000, status))
    await asyncio.sleep(dice.random())  # not everybody in the same moment
    while time.monotonic() < end:
        await ask("/cases", "/cases")
        case = dice.choice(cases)
        await asyncio.gather(*(ask("/cases/{id}" + p, f"/cases/{case}{p}") for p in PAGE))
        await asyncio.sleep(1)


async def _group(url: str, first: int, people: int, seconds: float) -> list[tuple[str, float, int]]:
    seen: list[tuple[str, float, int]] = []
    async with httpx.AsyncClient(base_url=url, timeout=30, limits=httpx.Limits(max_connections=200)) as client:
        cases = [c["id"] for c in (await client.get("/cases", headers={"Authorization": "Bearer mock-U-1"})).json()["items"]]
        end = time.monotonic() + seconds
        await asyncio.gather(*(person(client, first + n, cases, end, seen) for n in range(people)))
    return seen


def group(url: str, first: int, people: int, seconds: float) -> tuple[list[tuple[str, float, int]], float]:
    """Also says how busy this program was. If it is full, the numbers show the test and not the API."""
    start, cpu = time.monotonic(), time.process_time()
    seen = asyncio.run(_group(url, first, people, seconds))
    return seen, (time.process_time() - cpu) / (time.monotonic() - start)


def main(url: str, seconds: float = 10) -> int:
    failed, programs = 0, min(8, os.cpu_count() or 1)
    with ProcessPoolExecutor(programs) as pool:  # one program alone cannot ask fast enough for 25 people
        list(pool.map(time.sleep, [0.2] * programs))
        print(f"{seconds:g} seconds for each row.\n\n| People | Requests a second | Half within | 95 of 100 within | Slowest | Failed |\n|---|---|---|---|---|---|")
        for people in (1, 10, 25, 50):
            size = [len(range(i, people, programs)) for i in range(programs)]
            start = time.monotonic()
            parts = [f.result() for f in [pool.submit(group, url, sum(size[:i]), n, seconds) for i, n in enumerate(size) if n]]
            seen = [row for rows, _ in parts for row in rows]
            ms, bad = [m for _, m, _ in seen], sum(s != 200 for *_, s in seen)
            failed += bad
            print(f"| {people} | {len(seen) / (time.monotonic() - start):.0f} | {percentile(ms, 50):.0f} ms | {percentile(ms, 95):.0f} ms | {max(ms):.0f} ms | {bad} |", flush=True)
            if max(busy for _, busy in parts) > 0.8:
                print("The test program was full in this row, so the API may be faster than this.")
    print("\nSlowest pages in the last row (95 of 100 within):")
    for name in sorted({n for n, *_ in seen}, key=lambda n: -percentile([m for x, m, _ in seen if x == n], 95))[:3]:
        print(f"- {name}: {percentile([m for x, m, _ in seen if x == name], 95):.0f} ms")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8010"))
