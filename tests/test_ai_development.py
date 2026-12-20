from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from tools import ai_budget, ai_project_tools, asset_pipeline, develop_project, game_project


PRICING = {"model": "test-model", "input_usd_per_million": "2",
           "cached_input_usd_per_million": "0.25", "output_usd_per_million": "8"}


def provider_response(call=None, response_id="response-1", input_tokens=1000, output_tokens=150):
  output = []
  if call:
    name, arguments = call
    output.append({"type": "function_call", "name": name, "arguments": json.dumps(arguments), "call_id": response_id})
  return {"id": response_id, "model": PRICING["model"], "status": "completed", "output": output,
          "usage": {"input_tokens": input_tokens, "input_tokens_details": {"cached_tokens": input_tokens // 2},
                    "output_tokens": output_tokens, "output_tokens_details": {"reasoning_tokens": 20}}}


class ScriptedProvider:
  def __init__(self, calls):
    self.calls = iter(calls)
    self.responses = 0
    self.last_inputs = []

  def count(self, payload):
    self.last_inputs.append(len(payload["input"]))
    return 1000

  def respond(self, payload, output_limit, request_id):
    self.responses += 1
    return provider_response(next(self.calls), "response-" + str(self.responses))


class DevelopmentTests(unittest.TestCase):
  def setUp(self):
    temp = tempfile.TemporaryDirectory()
    self.addCleanup(temp.cleanup)
    self.root = Path(temp.name).resolve()
    self.project_root = self.root / "project"
    (self.project_root / "scripts").mkdir(parents=True)
    (self.project_root / "project.json").write_text('{"schema_version":1,"id":"pilot","version":"0.1.0"}')
    (self.project_root / "config.ini").write_text("[Game]\ninitial_state = TestState\n")
    self.ledger_path = self.root / "run.sqlite3"

  def ledger(self, cap=3_000_000_000, art=True, sound=True, max_calls=48, token_cap=None):
    ledger = ai_budget.Ledger(self.ledger_path, {"project": str(self.project_root), "pricing": PRICING,
                              "cap": cap, "stages": ["first", "art", "sound"], "max_calls": max_calls,
                              "token_cap": token_cap,
                              "generators": {"art": art, "sound": sound}})
    self.addCleanup(ledger.db.close)
    return ledger

  def tools(self, ledger):
    return ai_project_tools.ProjectTools(game_project.load_project(self.project_root), self.root / "engine",
                                         self.root, ledger, ledger.config["generators"], None)

  def test_reservation_counts_pending_requests_across_connections(self):
    ledger = self.ledger(cap=4_100_000)

    def reserve(stage):
      connection = ai_budget.Ledger(self.ledger_path)
      try:
        return connection.reserve(stage, 1000, 4096)
      except ai_budget.BudgetReached:
        return None
      finally:
        connection.db.close()

    with ThreadPoolExecutor(max_workers=2) as worker:
      results = list(worker.map(reserve, ("first", "art")))
    reservations = [result for result in results if result]
    self.assertEqual(len(reservations), 1)
    request_id, output_limit = reservations[0]
    self.assertEqual(output_limit, 262)
    self.assertEqual(ledger.report()["reserved_usd"], "0.004096000")
    ledger.settle(request_id, provider_response())
    report = ledger.report()
    self.assertEqual(report["spent_usd"], "0.002325000")
    self.assertEqual(report["reserved_usd"], "0.000000000")
    self.assertEqual(report["requests"][0]["reasoning"], 20)

  def test_missing_usage_remains_pending_until_reconciled(self):
    ledger = self.ledger()
    request_id, _ = ledger.reserve("first", 1000, 4096)
    with self.assertRaisesRegex(ValueError, "usage is missing"):
      ledger.settle(request_id, {"model": PRICING["model"]})
    report = ledger.report()
    self.assertEqual(report["stages"]["first"]["pending_requests"], 1)
    self.assertIsNone(report["requests"][0]["charged_usd"])
    ledger.settle(request_id, None)
    self.assertEqual(ledger.report()["requests"][0]["result"], "confirmed_unbilled")
    retry_id, _ = ledger.reserve("first", 1000, 4096)
    ledger.settle(retry_id, provider_response())
    self.assertEqual(len(ledger.report()["requests"]), 2)

  def test_over_reservation_settles_actual_usage_and_stops(self):
    ledger = self.ledger()
    request_id, _ = ledger.reserve("first", 1000, 256)
    with self.assertRaisesRegex(ai_budget.BudgetReached, "exceeded"):
      ledger.settle(request_id, provider_response(output_tokens=300))
    row = ledger.report()["requests"][0]
    self.assertEqual(row["output"], 300)
    self.assertEqual(row["result"], "usage_exceeded_reservation")

  def test_art_and_sound_can_be_independently_disabled(self):
    ledger = self.ledger(art=False)
    tools = self.tools(ledger)
    self.assertNotIn("generate_art", tools.schema_by_name)
    self.assertIn("error", json.loads(tools.dispatch("first", "generate_art", "{}")))
    for stage, pitch in (("first", 440), ("sound", 880)):
      args = {"asset_id": "pickup", "frequencies": [pitch], "note_ms": 110}
      self.assertEqual(json.loads(tools.dispatch(stage, "generate_sound", json.dumps(args)))["asset_id"], "pickup")
    events = ledger.report()["events"]
    self.assertEqual([event["stage"] for event in events], ["first", "sound"])
    self.assertNotEqual(events[0]["sha256"], events[1]["sha256"])
    self.assertEqual(asset_pipeline.load_registry(self.project_root)["pickup"]["sha256"], events[1]["sha256"])

  def test_agent_tool_paths_are_scoped(self):
    tools = self.tools(self.ledger())
    for path in ("../outside.lua", "scripts/../config.ini", "project.json", "scripts/data.py", "scripts/.hidden.lua"):
      with self.subTest(path=path):
        result = tools.dispatch("first", "write_file", json.dumps({"path": path, "text": "x"}))
        self.assertIn("error", json.loads(result))

  def test_gameplay_stage_uses_tool_loop_and_finishes_on_verified_package(self):
    ledger = self.ledger()
    tools = self.tools(ledger)
    provider = ScriptedProvider([("write_file", {"path": "scripts/test.lua", "text": "score = 0"}),
                                 ("generate_art", {"asset_id": "cell", "shape": "disc", "size": 24, "color": "#ffff00"}),
                                 ("package_game", {}), ("package_game", {})])

    def checkpoint(stage):
      ledger.event(stage, "package", path=f"{stage}.zip")
      return {"package": f"{stage}.zip"}

    with patch.object(tools, "package_game", side_effect=checkpoint):
      develop_project.run_stages([("first", "Build a game"), ("art", "Recolor the cell")],
                                 provider, ledger, tools, 48000, 4096, None)
    report = ledger.report()
    self.assertEqual(provider.last_inputs, [1, 3, 5, 2])
    self.assertEqual(report["latest_package"], "art.zip")
    self.assertEqual(report["stages"]["first"]["input_tokens"], 3000)
    self.assertEqual(report["stages"]["art"]["input_tokens"], 1000)
    self.assertEqual((self.project_root / "scripts/test.lua").read_text(), "score = 0")

  def test_response_is_blocked_before_dispatch_when_budget_cannot_cover_input(self):
    ledger = self.ledger(cap=3_000_000)
    tools = self.tools(ledger)
    ledger.event("first", "package", path="first.zip")
    provider = ScriptedProvider([])
    with self.assertRaises(ai_budget.BudgetReached):
      develop_project.run_stages([("art", "Recolor the cell")], provider, ledger, tools, 48000, 4096, None)
    self.assertEqual(provider.responses, 0)
    self.assertEqual(ledger.report()["requests"], [])
    self.assertEqual(ledger.report()["latest_package"], "first.zip")

  def test_shared_token_budget_reduces_output_and_blocks_later_stages(self):
    ledger = self.ledger(token_cap=2300)
    request_id, limit = ledger.reserve("first", 1000, 4096)
    self.assertEqual(limit, 1300)
    ledger.settle(request_id, provider_response())
    with self.assertRaisesRegex(ai_budget.RunLimitReached, "Remaining token budget"):
      ledger.reserve("art", 1000, 4096)
    self.assertEqual(ledger.report()["used_tokens"], 1150)

  def test_openai_uses_the_counted_input_in_a_bounded_stateless_request(self):
    client = develop_project.OpenAI("fixture-key")
    payload = {"model": "test-model", "instructions": "Package the game", "input": [], "tools": [],
               "parallel_tool_calls": False}
    response = provider_response()
    with patch.object(client, "post", side_effect=[{"input_tokens": 1000}, response]) as post:
      self.assertEqual(client.count(payload), 1000)
      self.assertIs(client.respond(payload, 512, "request-key"), response)
    post.assert_any_call("responses/input_tokens", payload)
    post.assert_any_call("responses", {**payload, "max_output_tokens": 512, "store": False,
                                        "service_tier": "default", "include": ["reasoning.encrypted_content"]},
                         "request-key")


if __name__ == "__main__":
  unittest.main()
