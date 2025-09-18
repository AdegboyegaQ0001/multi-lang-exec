# worker.py  (DB-aware; stdout-only grading)  -- improved C++ & Java handling
import os, json, time, textwrap
import redis
import docker
import psycopg
from psycopg.rows import dict_row

# --- Redis / Queue ---
REDIS_URL = os.getenv("REDIS_URL", "redis://redis:6379/0")
QUEUE     = os.getenv("QUEUE", "mlce:queue")
r = redis.Redis.from_url(REDIS_URL)

# --- Postgres (env provided by docker-compose) ---
def _pg_connect():
    dsn = os.getenv("DATABASE_URL")
    if dsn:
        return psycopg.connect(dsn, row_factory=dict_row)
    host = os.getenv("PGHOST", "db")
    port = int(os.getenv("PGPORT", "5432"))
    user = os.getenv("PGUSER", "postgres")
    pwd  = os.getenv("PGPASSWORD", "postgres")
    db   = os.getenv("PGDATABASE", "mlce")
    return psycopg.connect(
        host=host, port=port, user=user, password=pwd, dbname=db,
        row_factory=dict_row
    )

# --- Docker runner ---
client = docker.from_env()
IMAGES = {
    "python": "python:3.11-slim",
    "javascript": "node:20-slim",
    "java": "eclipse-temurin:17-jdk",
    "cpp": "gcc:13",
}

def _mk_cmd(lang: str, code: str, stdin_text: str, run_tlim_sec: int = 3) -> str:
    """
    Build a shell command that:
      1) writes source to /tmp
      2) compiles with its own generous timeout (where applicable)
      3) runs the user's program with a strict runtime timeout (run_tlim_sec)
    """
    if lang == "python":
        body = "main.py"; heredoc = "PY"
        run = f'timeout {run_tlim_sec}s python3 /tmp/main.py'
    elif lang == "javascript":
        body = "main.mjs"; heredoc = "JS"
        run = f'timeout {run_tlim_sec}s node /tmp/main.mjs'
    elif lang == "java":
        body = "Main.java"; heredoc = "J"
        # compile (max 20s), then run (strict runtime limit)
        run = f'( timeout 20s javac /tmp/Main.java ) && timeout {run_tlim_sec}s java -cp /tmp Main'
    elif lang == "cpp":
        body = "main.cpp"; heredoc = "CPP"
        # NOTE: drop -static; it causes very slow links and frequent timeouts
        # compile (max 25s), then run (strict runtime limit)
        run = f'( timeout 25s g++ -O2 -std=c++17 -pipe -o /tmp/main /tmp/main.cpp ) && timeout {run_tlim_sec}s /tmp/main'
    else:
        raise ValueError(f"unsupported language: {lang}")

    # Single shell with heredoc for source and stdin
    return textwrap.dedent(f"""\
    sh -lc 'cat > /tmp/{body} << "{heredoc}"
{code}
{heredoc}
    {run} << "IN"
{stdin_text}
IN'
    """)

def run_one(lang: str, code: str, stdin_text: str, tlim_sec: int = 3, mem="512m"):
    image = IMAGES[lang]
    cmd = _mk_cmd(lang, code, stdin_text, tlim_sec)

    try:
        client.images.get(image)
    except docker.errors.ImageNotFound:
        client.images.pull(image)

    container = client.containers.run(
        image, command=cmd, detach=True, remove=False,
        network_disabled=True, working_dir="/tmp",
        mem_limit=mem, pids_limit=128, stdin_open=False, tty=False,
        labels={"mlce-run": "true"}
    )
    try:
        exit_code = container.wait()["StatusCode"]
        out = container.logs(stdout=True,  stderr=False).decode("utf-8", "ignore")
        err = container.logs(stdout=False, stderr=True ).decode("utf-8", "ignore")
        return exit_code, out, err
    finally:
        try: container.remove(force=True)
        except Exception: pass

def _safe_json(raw) -> dict:
    s = raw.decode("utf-8", "ignore") if isinstance(raw, (bytes, bytearray)) else str(raw)
    s = s.lstrip("\ufeff").strip()
    return json.loads(s)

def _compare(got: str, expected: str) -> bool:
    return (got or "").rstrip("\r\n") == (expected or "").rstrip("\r\n")

def process_forever():
    print(f"Worker online. redis={REDIS_URL} queue={QUEUE}", flush=True)
    pg = _pg_connect()
    while True:
        _, raw = r.blpop(QUEUE, timeout=0)
        try:
            job = _safe_json(raw)
        except Exception as e:
            print(f"[worker] Skipping bad message: {raw!r} ({e})", flush=True)
            continue

        sub_id = job.get("submission_id") or job.get("submissionId")
        if not sub_id:
            print(f"[worker] Skipping: no submission_id in {job}", flush=True)
            continue

        with pg.cursor() as cur:
            cur.execute("SELECT * FROM submissions WHERE id=%s", (sub_id,))
            sub = cur.fetchone()
            if not sub:
                print(f"[worker] submission {sub_id} not found", flush=True)
                continue

            lang = sub["language"]
            code = sub["code"]
            assign_id = sub["assignment_id"]

            cur.execute("UPDATE submissions SET status='running' WHERE id=%s", (sub_id,))
            pg.commit()

            cur.execute(
                "SELECT id,input,expected_output,weight FROM test_cases WHERE assignment_id=%s ORDER BY id",
                (assign_id,)
            )
            tests = cur.fetchall()

        total_w = sum((t["weight"] or 1) for t in tests) or 1
        earned_w = 0

        for t in tests:
            t0 = time.time()
            stdout_text = ""
            stderr_text = ""
            rc = 0

            try:
                rc, stdout_text, stderr_text = run_one(lang, code, t["input"] or "")
            except Exception as e:
                rc = -1
                stdout_text = ""
                stderr_text = f"worker error: {e}"

            dur_ms = int((time.time() - t0) * 1000)

            passed = (rc == 0) and _compare(stdout_text, t["expected_output"])

            err_field = stderr_text
            if rc != 0:
                suffix = f"exit code {rc}"
                err_field = (err_field.rstrip("\n") + ("\n" if err_field.strip() else "") + suffix).rstrip("\n")

            with pg.cursor() as cur:
                cur.execute(
                    """INSERT INTO results (submission_id,test_case_id,passed,output,error,duration_ms,weight)
                       VALUES (%s,%s,%s,%s,%s,%s,%s)""",
                    (sub_id, t["id"], passed, stdout_text, err_field, dur_ms, t["weight"] or 1)
                )
                pg.commit()

            if passed:
                earned_w += (t["weight"] or 1)

        score = round(100 * earned_w / total_w, 2)
        with pg.cursor() as cur:
            cur.execute("UPDATE submissions SET status='done', score=%s WHERE id=%s", (score, sub_id))
            pg.commit()
        print(f"[worker] submission {sub_id}: score {score}", flush=True)

if __name__ == "__main__":
    process_forever()
