"""Persistent spending and usage accounting for a development run."""

from contextlib import contextmanager
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation, ROUND_CEILING
import json
import sqlite3
from uuid import uuid4


NANODOLLARS = 10**9


class BudgetReached(Exception):
  pass


class RunLimitReached(Exception):
  pass


def decimal_amount(value):
  try:
    amount = Decimal(str(value))
  except InvalidOperation as error:
    raise ValueError("Expected a nonnegative decimal amount") from error
  if not amount.is_finite() or not 0 <= amount <= 1_000_000:
    raise ValueError("Amount must be between 0 and 1000000")
  return amount


def rounded_cost(amount):
  return int(amount.to_integral_value(rounding=ROUND_CEILING))


def dollars(amount):
  return format(Decimal(amount) / NANODOLLARS, ".9f")


@dataclass(frozen=True)
class Pricing:
  model: str
  input: Decimal
  cached: Decimal
  output: Decimal

  @classmethod
  def parse(cls, data):
    permitted = {"model", "input_usd_per_million", "cached_input_usd_per_million", "output_usd_per_million"}
    if set(data) - permitted:
      raise ValueError("Pricing accepts only a model ID and token rates")
    model = data.get("model")
    if not isinstance(model, str) or not model.strip():
      raise ValueError("Pricing must specify the OpenAI model ID")
    input_rate = decimal_amount(data.get("input_usd_per_million"))
    cached_rate = decimal_amount(data.get("cached_input_usd_per_million", input_rate))
    output_rate = decimal_amount(data.get("output_usd_per_million"))
    if cached_rate > input_rate or not input_rate or not output_rate:
      raise ValueError("Prices must be positive and cached input cannot cost more than uncached input")
    return cls(model, input_rate * 1000, cached_rate * 1000, output_rate * 1000)

  def cost(self, input_tokens, cached_tokens, output_tokens):
    return rounded_cost((input_tokens - cached_tokens) * self.input
                        + cached_tokens * self.cached + output_tokens * self.output)


def token_count(value):
  if type(value) is not int or not 0 <= value <= 10**9:
    raise ValueError("Provider returned an invalid token count")
  return value


def usage_detail(usage, section, key):
  details = usage.get(section)
  if details is None:
    return 0
  if not isinstance(details, dict):
    raise ValueError("Provider returned invalid token details")
  return token_count(details.get(key, 0))


class Ledger:
  def __init__(self, path, create=None):
    if create is None and not path.is_file():
      raise ValueError(f"Run ledger is missing: {path}")
    self.db = sqlite3.connect(path, isolation_level=None)
    self.db.row_factory = sqlite3.Row
    if create is not None:
      self.db.executescript("""
        CREATE TABLE run (config TEXT NOT NULL, state TEXT NOT NULL, detail TEXT);
        CREATE TABLE requests (
          id TEXT PRIMARY KEY, stage TEXT NOT NULL, reserved INTEGER NOT NULL,
          input_limit INTEGER NOT NULL, output_limit INTEGER NOT NULL,
          charge INTEGER, input INTEGER, cached INTEGER, output INTEGER, reasoning INTEGER,
          response_id TEXT UNIQUE, result TEXT
        );
        CREATE TABLE events (stage TEXT NOT NULL, kind TEXT NOT NULL, data TEXT NOT NULL);
      """)
      self.db.execute("INSERT INTO run VALUES (?, 'running', NULL)", (json.dumps(create),))
    self.config = json.loads(self.db.execute("SELECT config FROM run").fetchone()[0])
    self.pricing = Pricing.parse(self.config["pricing"])

  @contextmanager
  def transaction(self, mode=""):
    self.db.execute(f"BEGIN {mode}")
    try:
      yield
      self.db.commit()
    except BaseException:
      self.db.rollback()
      raise

  def totals(self):
    return self.db.execute("""
      SELECT coalesce(sum(charge), 0), coalesce(sum(CASE WHEN charge IS NULL THEN reserved ELSE 0 END), 0), count(*)
      FROM requests
    """).fetchone()

  def tokens(self):
    return self.db.execute("""
      SELECT coalesce(sum(input + output), 0),
             coalesce(sum(CASE WHEN charge IS NULL THEN input_limit + output_limit ELSE 0 END), 0)
      FROM requests
    """).fetchone()

  def reserve(self, stage, input_tokens, max_output):
    input_tokens = token_count(input_tokens)
    with self.transaction("IMMEDIATE"):
      spent, reserved, calls = self.totals()
      if calls >= self.config["max_calls"]:
        raise RunLimitReached("Model call limit reached")
      remaining = self.config["cap"] - spent - reserved
      output = min(max_output, int((remaining - input_tokens * self.pricing.input) // self.pricing.output))
      if output < 256:
        raise BudgetReached("Remaining budget cannot cover input and 256 output tokens")
      token_cap = self.config.get("token_cap")
      if token_cap is not None:
        used_tokens, reserved_tokens = self.tokens()
        output = min(output, token_cap - used_tokens - reserved_tokens - input_tokens)
        if output < 256:
          raise RunLimitReached("Remaining token budget cannot cover input and 256 output tokens")
      request_id = uuid4().hex
      self.db.execute("""
        INSERT INTO requests (id, stage, reserved, input_limit, output_limit) VALUES (?, ?, ?, ?, ?)
      """, (request_id, stage, self.pricing.cost(input_tokens, 0, output), input_tokens, output))
    return request_id, output

  def settle(self, request_id, response):
    if response is None:
      input_tokens = cached = output = reasoning = 0
      response_id = None
      result = "confirmed_unbilled"
    else:
      if response.get("model") != self.pricing.model or response.get("service_tier") not in (None, "default"):
        raise ValueError("Provider model or service tier differs from the pinned pricing")
      usage = response.get("usage")
      if not isinstance(usage, dict):
        raise ValueError("Provider usage is missing. Reservation remains pending.")
      input_tokens = token_count(usage.get("input_tokens"))
      output = token_count(usage.get("output_tokens"))
      cached = usage_detail(usage, "input_tokens_details", "cached_tokens")
      reasoning = usage_detail(usage, "output_tokens_details", "reasoning_tokens")
      response_id = response.get("id")
      if not isinstance(response_id, str) or not response_id or cached > input_tokens or reasoning > output:
        raise ValueError("Provider returned inconsistent usage")
      result = "settled"
    charged = self.pricing.cost(input_tokens, cached, output)
    with self.transaction("IMMEDIATE"):
      row = self.db.execute("SELECT * FROM requests WHERE id = ?", (request_id,)).fetchone()
      if row is None or row["charge"] is not None:
        raise ValueError("Request does not have an outstanding reservation")
      over = charged > row["reserved"] or input_tokens > row["input_limit"] or output > row["output_limit"]
      self.db.execute("""
        UPDATE requests SET charge = ?, input = ?, cached = ?, output = ?, reasoning = ?,
          response_id = ?, result = ? WHERE id = ?
      """, (charged, input_tokens, cached, output, reasoning, response_id,
              "usage_exceeded_reservation" if over else result, request_id))
    if over:
      raise BudgetReached("Provider usage exceeded the reservation. Recorded actual usage and stopped.")

  def event(self, stage, kind, **data):
    self.db.execute("INSERT INTO events VALUES (?, ?, ?)", (stage, kind, json.dumps(data)))

  def finish(self, state, detail=None):
    self.db.execute("UPDATE run SET state = ?, detail = ?", (state, detail))

  def report(self):
    with self.transaction():
      spent, reserved, _ = self.totals()
      used_tokens, reserved_tokens = self.tokens()
      state, detail = self.db.execute("SELECT state, detail FROM run").fetchone()
      requests = [dict(row) for row in self.db.execute("SELECT * FROM requests ORDER BY rowid")]
      events = [dict(stage=row[0], kind=row[1], **json.loads(row[2]))
                for row in self.db.execute("SELECT * FROM events ORDER BY rowid")]
    stages = {}
    for stage in self.config["stages"]:
      rows = [row for row in requests if row["stage"] == stage]
      stages[stage] = {f"{key}_tokens": sum(row[key] or 0 for row in rows)
                       for key in ("input", "cached", "output", "reasoning")}
      stages[stage].update(spent_usd=dollars(sum(row["charge"] or 0 for row in rows)),
                           pending_requests=sum(row["charge"] is None for row in rows),
                           passed=any(event["stage"] == stage and event["kind"] == "passed" for event in events))
    for row in requests:
      row["reserved_usd"] = dollars(row.pop("reserved"))
      charge = row.pop("charge")
      row["charged_usd"] = None if charge is None else dollars(charge)
    latest = next((event["path"] for event in reversed(events) if event["kind"] == "package"), None)
    return {"state": state, "detail": detail, "project": self.config["project"],
            "provider": "openai", "model": self.pricing.model, "pricing": self.config["pricing"],
            "budget_usd": dollars(self.config["cap"]), "spent_usd": dollars(spent),
            "reserved_usd": dollars(reserved), "available_usd": dollars(max(0, self.config["cap"] - spent - reserved)),
            "token_budget": self.config.get("token_cap"), "used_tokens": used_tokens, "reserved_tokens": reserved_tokens,
            "limits": {key: self.config.get(key) for key in ("max_calls", "max_input_tokens", "max_output_tokens", "reasoning")},
            "generators": self.config["generators"], "latest_package": latest,
            "stages": stages, "requests": requests, "events": events}
