# MovieGlobe optional Python server

Use this version to save reports in SQLite and reopen them in a browser. Each report is accessible to anyone who can reach the server and knows the Douban ID. Keep the server on loopback for personal use.

## Run locally

Use Python 3.10 or newer. From the repository root, create a virtual environment.

```sh
python -m venv venv
```

Activate it with `venv\Scripts\Activate.ps1` in Windows PowerShell or `source venv/bin/activate` on macOS and Linux. Then run the following commands.

```sh
cd public_app
python -m pip install -r requirements.txt
python start.py
```

Open [the local viewer](http://127.0.0.1:8000/). Enter your Douban ID or a profile URL such as `https://www.douban.com/people/your-id/`. Leave the process running while it reads the public list. The worker handles one import at a time.

For development, `python -m uvicorn public_app.app:app` from the repository root also works. Run a single worker process because the queue lives in memory. The viewer shares `frontend/src/legacy-globe.js` and `web/assets/earth.webp` with the other project files. Keep these directories together. To serve Globe.gl locally, run `npm ci` in `frontend`. Without a local installation, the report loads the pinned bundle from jsDelivr and checks its integrity.

## Data and limits

- The standard-library importer requests public watched-list pages sequentially, at least 1.5 seconds apart. It stops on access restrictions, missing pagination or inconsistent results. Import duration depends on list length and network conditions.
- No login, API credentials or raw page cache are needed. The importer does not record review text. The public count may differ from the profile heading if some entries are hidden.
- Each visible title is looked up using its Douban subject ID in [the local catalog](../web/data/locations.json). Pins represent documented filming locations, including regions and countries. A title without a match contributes to the public count but gets no pin.
- This server stores matched titles, poster links, locations and aggregate counts in `public_app/data/movieglobe.db`. Set `MOVIEGLOBE_DATA_DIR` before starting to use a different directory. Repeating an ID reuses the saved report for this format version. To create fresh reports without discarding older data, restart with a new empty data directory.
- Poster requests go to Douban's image hosts when the browser displays them. The app has no authentication or public deployment controls. Add access control, request quotas and a retention policy before exposing it to other users.

## Local JSON only

From the repository root, `python start.py` reads an ID and writes `frontend/public/movies.json` for the React viewer. This path needs only the Python standard library. It does not write to the server database. Keep generated files out of version control.

## Tests

From the repository root, run `python -m unittest public_app.test_pipeline`. The tests use synthetic pages and make no network requests.
