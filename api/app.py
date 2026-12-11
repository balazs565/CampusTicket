import os
import socket
from pathlib import Path

import psycopg
from flask import Flask, jsonify, request
from psycopg.rows import dict_row

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 16_384

INSTANCE = socket.gethostname()
TICKET_FIELDS = "id, title, location, status, created_at"
STATUSES = ("open", "resolved")


def connect():
    return psycopg.connect(
        host=os.environ.get("DB_HOST", "db"),
        dbname=os.environ.get("DB_NAME", "campus"),
        user=os.environ.get("DB_USER", "campus"),
        password=Path(os.environ["DB_PASSWORD_FILE"]).read_text().strip(),
        connect_timeout=3,
        row_factory=dict_row,
    )


@app.after_request
def set_response_headers(response):
    response.headers["X-API-Instance"] = INSTANCE
    response.headers["Cache-Control"] = "no-store"
    return response


@app.errorhandler(psycopg.Error)
def database_error(error):
    app.logger.error("Adatbázishiba (%s)", type(error).__name__)
    return jsonify(error="Az adatbázis átmenetileg nem elérhető. Próbáld újra."), 503


@app.get("/api/health")
def health():
    return jsonify(status="ok", instance=INSTANCE)


@app.get("/api/tickets")
def list_tickets():
    with connect() as db:
        tickets = db.execute(
            f"SELECT {TICKET_FIELDS} FROM tickets ORDER BY id DESC LIMIT 100"
        ).fetchall()
    return jsonify(tickets)


@app.post("/api/tickets")
def create_ticket():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify(error="JSON objektumot adj meg."), 400

    fields = {}
    for field, label, limit in (("title", "Hiba", 120), ("location", "Helyszín", 60)):
        value = data.get(field)
        if not isinstance(value, str) or not 1 <= len(value.strip()) <= limit or "\x00" in value:
            return jsonify(error=f"A(z) {label.lower()} mező hossza 1–{limit} karakter lehet."), 400
        fields[field] = value.strip()

    with connect() as db:
        ticket = db.execute(
            f"INSERT INTO tickets (title, location) VALUES (%s, %s) RETURNING {TICKET_FIELDS}",
            (fields["title"], fields["location"]),
        ).fetchone()
    return jsonify(ticket), 201


@app.patch("/api/tickets/<int:ticket_id>")
def change_status(ticket_id):
    data = request.get_json(silent=True)
    status = data.get("status") if isinstance(data, dict) else None
    if status not in STATUSES:
        return jsonify(error="Érvénytelen hibajegyállapot."), 400
    if not 0 < ticket_id <= 2**31 - 1:
        return jsonify(error="A hibajegy nem található."), 404

    with connect() as db:
        ticket = db.execute(
            f"UPDATE tickets SET status = %s WHERE id = %s RETURNING {TICKET_FIELDS}",
            (status, ticket_id),
        ).fetchone()
    if ticket is None:
        return jsonify(error="A hibajegy nem található."), 404
    return jsonify(ticket)
