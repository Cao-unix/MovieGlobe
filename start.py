"""Generate movies.json for the classic React viewer using the standard library."""

import argparse
import json
from pathlib import Path
from tempfile import NamedTemporaryFile

from public_app.pipeline import run_pipeline


OUTPUT = Path(__file__).resolve().parent / "frontend/public/movies.json"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("profile", nargs="?", help="Douban user ID or profile URL")
    args = parser.parse_args()
    temp = None
    try:
        profile = args.profile or input("Douban user ID or profile URL: ")
        report = run_pipeline(profile, lambda p, message: print(f"{p:3}%  {message}", flush=True))
        OUTPUT.parent.mkdir(parents=True, exist_ok=True)
        # Leave the previous working globe intact if reading or writing fails.
        with NamedTemporaryFile(mode="w", encoding="utf-8", dir=OUTPUT.parent, delete=False) as f:
            temp = Path(f.name)
            json.dump(report["movies"], f, ensure_ascii=False, separators=(",", ":"))
        temp.replace(OUTPUT)
    except (ValueError, OSError, EOFError) as exc:
        parser.exit(1, f"Import stopped. {exc}\n")
    finally:
        if temp is not None:
            temp.unlink(missing_ok=True)
    print(f"Mapped {report['point_count']} of {report['movie_count']} public titles to {OUTPUT}.")
    print("From the frontend directory, run npm ci once and npm run dev to open the viewer.")


if __name__ == "__main__":
    main()
