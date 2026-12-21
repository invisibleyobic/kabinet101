"""Private, idempotent import of an authoritative points snapshot, never a guest API."""
import argparse
import os
import sqlite3
import time
from pathlib import Path


def sync(number, points, timestamp):
    if not 0 <= points <= 2_147_483_647 or not 0 < timestamp <= int(time.time()):
        raise ValueError("Invalid snapshot")
    path = Path(os.environ["K101_DB"]).resolve(strict=True)
    conn = sqlite3.connect(path)
    try:
        with conn:
            if not conn.execute("SELECT id FROM member WHERE id=?", (number,)).fetchone():
                raise ValueError("Unknown member")
            return conn.execute("""UPDATE member SET points=?, updated_at=? WHERE id=?
                AND (updated_at IS NULL OR updated_at<?)""",
                (points, timestamp, number, timestamp)).rowcount == 1
    finally:
        conn.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("number")
    parser.add_argument("points", type=int)
    parser.add_argument("unix_time", type=int)
    args = parser.parse_args()
    print("Updated" if sync(args.number, args.points, args.unix_time) else "Already current")
