# Runfun

Run fun is your personal running coach in your pocket. You can set your run goal, ow many km's you want to 
run and how much tine you want it to take at the `/runs` page. After starting your run, th epage watches your 
device GPS records the points and draws the route on a map. Information on the run is stored to provide your 
running pace and show if you are ahead or bhind the planned run. 

The aim of the App basically is to set a run goal and at the end have an anaylysis of how your run went compared to the goal. 

## What you need

- [`uv`](https://docs.astral.sh/uv/getting-started/installation/), the package
  manager used below. You can use uv ti instal python preferably Python 3.10 or newer 
- A MongoDB server listening on `localhost:27017`. Two ways to get one are
  in the next section. Install notes:
  [MongoDB Community](https://www.mongodb.com/docs/manual/installation/),
  or [Docker](https://docs.docker.com/get-started/get-docker/).

## Setup

Clone the repo and move into it:

```bash
git clone https://github.com/PaulBLim/runfun.git
cd runfun
```

Install the Python dependencies from `requirements.txt`:

```bash
uv venv --python 3.12
uv pip install -r requirements.txt
```

`uv venv` creates `.venv` in this folder and downloads Python 3.12 if you
do not already have it
([installing Python with uv](https://docs.astral.sh/uv/guides/install-python/)).
`.venv` is gitignored. Later commands use `uv run`, which picks up that
environment, so you do not have to activate it.

## Start the database

The app connects to `mongodb://localhost:27017` and uses the database
`runs_coach`, collection `runs`. MongoDB creates both the first time a run
is saved. You do not create them by hand. You can However load some runs
by following the ## Load sample runs instructions below.

Pick one of the two options.

### Option A: MongoDB Community on this machine

macOS, with [Homebrew](https://brew.sh/):

```bash
brew tap mongodb/brew
brew update
brew install mongodb-community
brew services start mongodb-community
```

That follows the
[macOS install guide](https://www.mongodb.com/docs/manual/tutorial/install-mongodb-on-os-x/).
Stop it later with `brew services stop mongodb-community`.

Windows: run the installer from the
[Windows install guide](https://www.mongodb.com/docs/manual/tutorial/install-mongodb-on-windows/)
and leave **Install MongoDB as a Service** checked. The service listens on
port 27017. Start it from an Administrator PowerShell if it is not running:

```powershell
net start MongoDB
```

Ubuntu: follow the
[Ubuntu install guide](https://www.mongodb.com/docs/manual/tutorial/install-mongodb-on-ubuntu/),
then:

```bash
sudo systemctl enable --now mongod
```

Other Linux distributions are listed on the
[installation page](https://www.mongodb.com/docs/manual/installation/).

Check that the server answers. [`mongosh`](https://www.mongodb.com/docs/mongodb-shell/install/)
ships with Community Edition:

```bash
mongosh "mongodb://localhost:27017"
```

You should get a prompt. `exit` leaves it.

### Option B: MongoDB in Docker

From this folder, with [Docker Desktop](https://docs.docker.com/get-started/get-docker/)
or the Docker Engine running:

```bash
docker compose up -d
```

`docker-compose.yml` publishes `mongo:7` on port 27017 and keeps the data
in a volume named `runfun-mongo`. Stop it with `docker compose down`.
Add `-v` to that command only when you also want to delete the saved runs.
Image details: [mongo on Docker Hub](https://hub.docker.com/_/mongo).

## Load sample runs

`seed_runs.json` holds some finished run history copied from MongoDB. While MongoDB
is already running, run the comand below to load the run history:

```bash
uv run python seed.py
```

That writes them into `runs_coach.runs`, and they show up under **Run
history**. Running it again replaces those same seven documents. It does
not copy any other run, and it does not delete runs you record yourself.

The script uses the same `MONGO_URI` as the app. With no `.env`, that is
the local database.

## Run the program

From this folder, with MongoDB already listening:

```bash
uv run uvicorn main:app --reload
```

Then open:

- the coach: http://127.0.0.1:8000/run
- the API docs: http://127.0.0.1:8000/docs
- a health check: http://127.0.0.1:8000/

`GET /` returns `{"status": "ok"}` and does not touch the database. On the
coach page, set a distance and a time.You can see the run preview by opening
the `preview plan` dropdown.
When you click Start run, the browser will ask for location permission. 

Finished runs show up under **Run history** on the same page. The map tiles
come from [OpenStreetMap](https://www.openstreetmap.org/copyright) through
[Leaflet](https://leafletjs.com/), loaded from a CDN, so the page needs a
network connection to draw the map.

A run is finished when you click the Stop button. At the buttom of the page you can find 
a summary of finished runs complete with a graph comparing the actual run to the expected run. 

Stop the server with Ctrl-C.



## Check the tests

```bash
uv run pytest
```

The tests live in `tests/`. They mock the database, so MongoDB does not
have to be running. `pytest` is configured in `pytest.ini`.

## Try the API by hand

With the server running, open http://127.0.0.1:8000/docs, click an
endpoint, then **Try it out**.

Or use [Bruno](https://www.usebruno.com/downloads): open the `bruno/` folder
as a collection (**Open Collection**). It has a request for every endpoint,
including the error cases. Each one checks its status code, and its **Docs**
tab says what that request is for. Right-click the **Runs** folder and
choose **Run** to send them in order. "Start a run" saves the new id as
`{{runId}}` for the requests after it. The server address is the collection
variable `{{baseUrl}}`.

Or use curl. Saving a run and a point needs MongoDB to be up:

```bash
# Health check. Does not use the database.
curl http://127.0.0.1:8000/

# Preview a 5 km / 30 min plan. Nothing is saved.
curl -X POST http://127.0.0.1:8000/pace/plan \
  -H "Content-Type: application/json" \
  -d '{"goal_distance_km": 5, "goal_time_minutes": 30}'

# Start a run. Copy the "id" from the response.
curl -X POST http://127.0.0.1:8000/runs \
  -H "Content-Type: application/json" \
  -d '{"goal_distance_km": 5, "goal_time_minutes": 30}'

# Send one GPS point. Replace RUN_ID.
curl -X POST http://127.0.0.1:8000/runs/RUN_ID/points \
  -H "Content-Type: application/json" \
  -d '{"latitude": 52.52, "longitude": 13.405, "accuracy_m": 8, "recorded_at": "2026-11-29T18:00:00Z"}'

# Finish it, then read it back.
curl -X POST http://127.0.0.1:8000/runs/RUN_ID/finish
curl http://127.0.0.1:8000/runs/RUN_ID

# List every run, or only finished ones.
curl http://127.0.0.1:8000/runs
curl "http://127.0.0.1:8000/runs?finished_only=true"

# Delete a finished run.
curl -i -X DELETE http://127.0.0.1:8000/runs/RUN_ID
```

A goal of `0`, a latitude outside -90..90, or a `recorded_at` with no
timezone comes back as `422`. That check is done by the Pydantic models in
`models.py` before anything is written.

## Layout

| File | Role |
| --- | --- |
| `main.py` | HTTP routes and the mounted page. |
| `models.py` | Validated shapes for a new run and a GPS point. |
| `repository.py` | Reads and writes run documents. |
| `database.py` | Connects to MongoDB and exposes the `runs` collection. |
| `pace.py` | Split plan and ahead / behind status. |
| `distance.py` | Distance between GPS points, in kilometres. |
| `run_page/` | The coach page: HTML, CSS, and the browser scripts. |
| `requirements.txt` | Python dependencies. |
| `docker-compose.yml` | Optional local MongoDB. |
| `.env.example` | Sample `MONGO_URI`. |
| `seed.py` | Loads `seed_runs.json` into the runs collection. |
| `seed_runs.json` | Seven finished runs used as sample history. |
| `bruno/` | Bruno collection for every endpoint. |

## Dependencies

Installed from `requirements.txt` by the `uv pip install` command above:

| Package | Used for |
| --- | --- |
| [FastAPI](https://fastapi.tiangolo.com/) | The HTTP API and `/docs`. |
| [Uvicorn](https://www.uvicorn.org/) | The server that runs `main:app`. |
| [PyMongo](https://pymongo.readthedocs.io/en/stable/) | The MongoDB client. |
| [Pydantic](https://docs.pydantic.dev/latest/) | Request validation. |
| [python-dotenv](https://github.com/theskumar/python-dotenv) | Reading `.env`. |
| [haversine](https://pypi.org/project/haversine/) | Distance between two GPS points. |
| [pytest](https://docs.pytest.org/) | The tests in `tests/`. |
| [HTTPX](https://www.python-httpx.org/) | The test client FastAPI uses. |
