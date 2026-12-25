### Task 5: The Lambda handler

**Files:**
- Create: `mail/lambda/inbound.py`, `mail/README.md`
- Test: `mail/test/test_inbound.py`

**Interfaces:**
- Consumes: everything from Tasks 1 to 4.
- Produces:
  - `handler(event: dict, context) -> dict`: for an SES event (`event["Records"][0]["eventSource"] == "aws:ses"`) returns `{"message_id": str, "results": [{"recipient": str, "action": str, "flag": str | None, "sent": bool}]}`; for a direct event `{"action": "forward", "message_id": str}` re-runs the forward for that stored message and returns `{"message_id", "sent": bool, "error": str | None}`; any other event raises `ValueError`.
  - Module-level `deps()` returns `(store, ses_client, settings)` built from the environment once; tests replace `inbound._deps` with a tuple of fakes. `settings` is a `Settings` dataclass: `domain`, `owner`, `bucket`, `table`, `config_set`, `function_name`, read from `MAIL_DOMAIN`, `MAIL_OWNER`, `MAIL_BUCKET`, `MAIL_TABLE`, `MAIL_CONFIG_SET`.
  - `send(ses, raw: bytes, *, from_address: str, to: list[str], config_set: str) -> str`: `sesv2 send_email(FromEmailAddress, Destination={"ToAddresses": to}, Content={"Raw": {"Data": raw}}, ConfigurationSetName)`, returns `MessageId`; a `ClientError` is caught by the caller and logged as the row's `error`.

Per envelope recipient of an SES event, in order: `parse_recipient`; `None` is skipped. `reverse`: `pair_for(token)`; unknown token or `not is_owner(...)` archives under the alias (or under `unknown-reverse` when the token is unknown) with flag `misuse`; else `build_reply`, `send` as the alias, `write_sent`, `index_message(direction="out")`. `alias`: `ensure_alias`, `policy` with `receipt["dmarcPolicy"]` (SES provides `dmarcPolicy` when present, else `None`); `drop` bumps `blocked=True`, deletes the raw object when the flag is `virus`, indexes nothing; `archive` indexes with `forwarded=False` and the flag; `forward` computes `reverse_alias = "reply." + token_for(local, summary["from"]) + "@" + <envelope recipient's domain>`, `build_forward`, `send` to the owner from `local@domain`, indexes `forwarded=True`, or `forwarded=False` with the error message in the row on `ClientError`.

- [ ] **Step 1: Write the failing tests**

Build events with a helper `ses_event(message_id, source, recipients, verdicts, dmarc_policy=None)` shaped like SES's Lambda action payload (`Records[0].ses.mail.{messageId, source, destination}`, `Records[0].ses.receipt.{recipients, spamVerdict, virusVerdict, spfVerdict, dkimVerdict, dmarcVerdict, dmarcPolicy}`). `FakeSES` records `send_email` calls and can be told to raise `ClientError` with code `MessageRejected`.

```python
class Forward(unittest.TestCase):
    def test_new_alias_is_created_and_forwarded(self):
        out = handler(ses_event("m1", "ada@example.com", ["Hello@csarko.sh"], OK), None)
        self.assertEqual(out["results"][0], {"recipient": "Hello@csarko.sh", "action": "forward", "flag": None, "sent": True})
        sent = ses.calls[0]
        self.assertEqual((sent["FromEmailAddress"], sent["Destination"]["ToAddresses"]), ("hello@csarko.sh", ["owner@example.net"]))
        self.assertEqual(parse(sent["Content"]["Raw"]["Data"])["Reply-To"], "reply." + store.token_for("hello", "ada@example.com") + "@csarko.sh")
        self.assertEqual(store.get_alias("hello")["count"], 1)
        self.assertTrue(store.message_by_id("m1")["forwarded"])
    def test_trial_subdomain_reverse_alias_uses_that_domain(self):
        handler(ses_event("m2", "ada@example.com", ["hello@test.csarko.sh"], OK), None)
        self.assertTrue(parse(ses.calls[0]["Content"]["Raw"]["Data"])["Reply-To"].endswith("@test.csarko.sh"))
    def test_send_failure_leaves_row_unforwarded(self):
        ses.fail_with("MessageRejected")
        out = handler(ses_event("m3", "ada@example.com", ["hello@csarko.sh"], OK), None)
        self.assertFalse(out["results"][0]["sent"])
        row = store.message_by_id("m3")
        self.assertFalse(row["forwarded"]); self.assertIn("MessageRejected", row["error"])

class PolicyPaths(unittest.TestCase):
    def test_blocked_alias_drops_and_counts(self):
        store.ensure_alias("spammy", "x@example.com"); store.set_state("spammy", "block")
        out = handler(ses_event("m4", "x@example.com", ["spammy@csarko.sh"], OK), None)
        self.assertEqual(out["results"][0]["action"], "drop")
        self.assertEqual(ses.calls, []); self.assertIsNone(store.message_by_id("m4"))
        self.assertEqual(store.get_alias("spammy")["count_blocked"], 1)
    def test_virus_deletes_raw(self):
        handler(ses_event("m5", "x@example.com", ["hello@csarko.sh"], {**OK, "virus": "FAIL"}), None)
        self.assertNotIn("raw/m5", s3.objects)
    def test_spam_archives(self):
        out = handler(ses_event("m6", "x@example.com", ["hello@csarko.sh"], {**OK, "spam": "FAIL"}), None)
        self.assertEqual(out["results"][0]["action"], "archive")
        self.assertEqual(store.message_by_id("m6")["flags"], ["spam"]); self.assertEqual(ses.calls, [])

class Reverse(unittest.TestCase):
    def setUp(self):
        self.token = store.token_for("hello", "ada@example.com")
        s3.objects["raw/r1"] = FIX["gmail-reply"]
    def test_owner_reply_goes_out_as_alias(self):
        out = handler(ses_event("r1", "owner@example.net", [f"reply.{self.token}@csarko.sh"], OK), None)
        self.assertTrue(out["results"][0]["sent"])
        sent = ses.calls[0]
        self.assertEqual((sent["FromEmailAddress"], sent["Destination"]["ToAddresses"]), ("hello@csarko.sh", ["ada@example.com"]))
        self.assertEqual(store.message_by_id(ses.message_ids[0])["direction"], "out")
        self.assertIn("sent/" + ses.message_ids[0], s3.objects)
    def test_forged_envelope_with_dmarc_fail_is_misuse(self):
        out = handler(ses_event("r2", "owner@example.net", [f"reply.{self.token}@csarko.sh"], {**OK, "dmarc": "FAIL"}), None)
        self.assertEqual((out["results"][0]["action"], out["results"][0]["flag"]), ("archive", "misuse"))
        self.assertEqual(ses.calls, [])
    def test_unknown_token_is_misuse(self):
        out = handler(ses_event("r3", "owner@example.net", ["reply.zzzzzzzzzzzz@csarko.sh"], OK), None)
        self.assertEqual(out["results"][0]["flag"], "misuse"); self.assertEqual(ses.calls, [])

class DirectForward(unittest.TestCase):
    def test_reforward_by_id(self):
        ses.fail_with("MessageRejected")
        handler(ses_event("m7", "ada@example.com", ["hello@csarko.sh"], OK), None)
        ses.fail_with(None)
        out = handler({"action": "forward", "message_id": "m7"}, None)
        self.assertTrue(out["sent"]); self.assertTrue(store.message_by_id("m7")["forwarded"])
    def test_unknown_event_raises(self):
        with self.assertRaises(ValueError):
            handler({"hello": 1}, None)
```

In `setUp`, the raw object for each `ses_event` message id is placed in `s3.objects["raw/<id>"]` (the `plain.eml` fixture unless a test says otherwise), and `inbound._deps = (store, ses, Settings(domain="csarko.sh", owner="owner@example.net", ...))`.

- [ ] **Step 2: Run to verify failure.** Expected: FAIL, `mail.lambda.inbound` missing.

- [ ] **Step 3: Implement `inbound.py`** per the Interfaces block. Log one JSON line per recipient with `print(json.dumps({...}))` carrying message id, alias, action, flag, sent, error; never the owner address or a subject.

- [ ] **Step 4: Run the whole suite.** Run: `python3 -m unittest discover -s mail/test -t . -v`. Expected: all OK.

- [ ] **Step 5: Write `mail/README.md`**: what the folder is (the Lambda behind `_infra/modules/aws-mail`), the test command, the spec and plan paths, "the skill that reads this lives in csarkosh/skills-general".

- [ ] **Step 6: Commit**

```bash
git add mail/lambda/inbound.py mail/test/test_inbound.py mail/README.md
git commit -m "Mail: the inbound Lambda"
```

---

