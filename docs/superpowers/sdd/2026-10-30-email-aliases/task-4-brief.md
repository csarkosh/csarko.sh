### Task 4: The store

**Files:**
- Create: `mail/lambda/store.py`
- Test: `mail/test/test_store.py`

**Interfaces:**
- Produces `class Store:` constructed `Store(table_name: str, bucket: str, *, dynamodb=None, s3=None, retention_days: int = 365, now: Callable[[], datetime] | None = None)` (the clients are injectable for tests; defaults are `boto3.resource("dynamodb").Table(...)` and `boto3.client("s3")`).
  - `get_alias(local: str) -> dict | None`
  - `ensure_alias(local: str, first_from: str) -> dict`: `PutItem` with `ConditionExpression="attribute_not_exists(pk)"`; on `ConditionalCheckFailedException` returns the existing row. New row: `{"pk": "ALIAS#<local>", "sk": "ALIAS", "local", "state": "forward", "created": iso, "first_from", "last_seen": iso, "count": 0, "count_blocked": 0, "protected": False}`.
  - `bump(local: str, *, blocked: bool) -> None`: `UpdateItem` adding 1 to `count` or `count_blocked` and setting `last_seen`.
  - `set_state(local: str, state: str, *, name: str | None = None, note: str | None = None) -> dict`: refuses `block` on a protected row by raising `ProtectedAlias`.
  - `index_message(local: str, message_id: str, *, direction: str, summary: dict, s3_key: str, verdicts: dict | None, forwarded: bool, flags: list[str]) -> None`: item `pk="MSG#<local>"`, `sk="<iso>#<message_id>"`, `message_id` (GSI key), `expires` = now + retention as epoch seconds.
  - `mark_forwarded(local: str, sk: str, forwarded: bool, error: str | None) -> None`
  - `message_by_id(message_id: str) -> dict | None` (GSI `by-id`, exact match).
  - `token_for(alias_local: str, external: str) -> str`: queries GSI `by-pair` on `pair = "<alias_local>#<external>"`; if none, mints with `mint_token()` and `PutItem` conditional on `attribute_not_exists(pk)` (retry once on collision); item `pk="REPLY#<token>"`, `sk="REPLY"`, `token`, `alias`, `external`, `pair`, `created`, `last_used`.
  - `pair_for(token: str) -> tuple[str, str] | None` (updates `last_used`).
  - `read_raw(key: str) -> bytes`, `delete_raw(key: str) -> None`, `write_sent(message_id: str, raw: bytes) -> str` (key `sent/<message_id>`).
  - `class ProtectedAlias(Exception)`.
- Key helpers at module level for the skill to mirror: `alias_key(local) -> dict`, `message_sk(iso, message_id) -> str`, `pair_key(alias_local, external) -> str`.

- [ ] **Step 1: Write the failing tests**

Use a `FakeTable` in the test module: an in-memory dict keyed by `(pk, sk)` implementing `put_item` (honouring `ConditionExpression == "attribute_not_exists(pk)"`), `get_item`, `update_item` (for the three update shapes the store uses), `query` (for `KeyConditionExpression` on `pk` and the two GSIs by `IndexName`). About 60 lines. A `FakeS3` holds a dict of bytes.

```python
class EnsureAlias(unittest.TestCase):
    def test_creates_then_returns_existing(self):
        a = store.ensure_alias("hello", "ada@example.com")
        b = store.ensure_alias("hello", "bob@example.com")
        self.assertEqual(a["first_from"], "ada@example.com")
        self.assertEqual(b, a)  # the second writer lost the conditional put and got the row
    def test_new_row_shape(self):
        a = store.ensure_alias("hello", "ada@example.com")
        self.assertEqual((a["state"], a["count"], a["protected"]), ("forward", 0, False))

class SetState(unittest.TestCase):
    def test_block_protected_raises(self):
        table.seed({"pk": "ALIAS#postmaster", "sk": "ALIAS", "local": "postmaster", "state": "forward", "protected": True})
        with self.assertRaises(ProtectedAlias):
            store.set_state("postmaster", "block")
    def test_block_normal(self):
        store.ensure_alias("spammy", "x@example.com")
        self.assertEqual(store.set_state("spammy", "block")["state"], "block")

class Tokens(unittest.TestCase):
    def test_same_pair_same_token(self):
        self.assertEqual(store.token_for("hello", "ada@example.com"), store.token_for("hello", "ada@example.com"))
    def test_different_pair_different_token(self):
        self.assertNotEqual(store.token_for("hello", "ada@example.com"), store.token_for("hello", "bob@example.com"))
    def test_pair_for_round_trip(self):
        t = store.token_for("hello", "ada@example.com")
        self.assertEqual(store.pair_for(t), ("hello", "ada@example.com"))
        self.assertIsNone(store.pair_for("nosuchtoken22"))

class Index(unittest.TestCase):
    def test_message_by_id_and_expiry(self):
        store.index_message("hello", "m1", direction="in", summary=SUMMARY, s3_key="raw/m1", verdicts=OK, forwarded=True, flags=[])
        row = store.message_by_id("m1")
        self.assertEqual(row["pk"], "MSG#hello")
        self.assertEqual(row["expires"], int(NOW.timestamp()) + 365 * 86400)
    def test_mark_forwarded(self):
        store.index_message("hello", "m1", direction="in", summary=SUMMARY, s3_key="raw/m1", verdicts=OK, forwarded=False, flags=[])
        store.mark_forwarded("hello", store.message_by_id("m1")["sk"], True, None)
        self.assertTrue(store.message_by_id("m1")["forwarded"])
```

- [ ] **Step 2: Run to verify failure.** Expected: FAIL, `mail.lambda.store` missing.

- [ ] **Step 3: Implement `store.py`** with the signatures above. Timestamps are `now().isoformat(timespec="seconds")` in UTC.

- [ ] **Step 4: Run to verify pass.** Expected: all OK. (boto3 is imported lazily inside the default-client branches, so the tests run without it installed.)

- [ ] **Step 5: Commit**

```bash
git add mail/lambda/store.py mail/test/test_store.py
git commit -m "Mail: the alias, message and reverse-alias store"
```

---

