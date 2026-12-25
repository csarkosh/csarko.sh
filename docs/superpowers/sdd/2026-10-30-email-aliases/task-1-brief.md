### Task 1: Recipient parsing and the alias policy

**Files:**
- Create: `mail/lambda/mailkit.py`, `mail/lambda/__init__.py` (empty), `mail/test/__init__.py` (empty)
- Test: `mail/test/test_mailkit.py`

**Interfaces:**
- Produces:
  - `PROTECTED: frozenset[str] = frozenset({"postmaster", "abuse", "dmarc"})`
  - `@dataclass(frozen=True) class Recipient: kind: Literal["alias", "reverse"]; local: str; domain: str` where for `reverse`, `local` is the token.
  - `parse_recipient(address: str, base_domain: str) -> Recipient | None`: lower-cases; `None` when the address's domain is neither `base_domain` nor a subdomain of it; `reply.<token>@<domain>` is `kind="reverse"` with `local=<token>`; everything else is `kind="alias"` with `domain` the base domain.
  - `Action = Literal["drop", "archive", "forward"]`
  - `policy(state: str, verdicts: dict[str, str], dmarc_policy: str | None) -> tuple[Action, str | None]`: returns the action and a flag (`None`, `"spam"`, `"virus"`). Order from spec section 5.1: `block` drops; virus `FAIL` drops with flag `virus`; spam `FAIL`, or DMARC `FAIL` with `dmarc_policy == "reject"`, archives with flag `spam`; `archive` archives; `forward` forwards. `verdicts` keys: `spam`, `virus`, `spf`, `dkim`, `dmarc`, values SES's `PASS`/`FAIL`/`GRAY`/`PROCESSING_FAILED`.

- [ ] **Step 1: Write the failing tests**

```python
class ParseRecipient(unittest.TestCase):
    def test_alias_is_lowercased(self):
        self.assertEqual(parse_recipient("Alias@CSARKO.SH", "csarko.sh"), Recipient("alias", "alias", "csarko.sh"))
    def test_subdomain_alias_maps_to_base_domain(self):
        self.assertEqual(parse_recipient("hello@test.csarko.sh", "csarko.sh"), Recipient("alias", "hello", "csarko.sh"))
    def test_reverse_alias_keeps_its_domain(self):
        self.assertEqual(parse_recipient("reply.abc234def567@test.csarko.sh", "csarko.sh"), Recipient("reverse", "abc234def567", "test.csarko.sh"))
    def test_foreign_domain_is_none(self):
        self.assertIsNone(parse_recipient("x@notcsarko.sh", "csarko.sh"))

class Policy(unittest.TestCase):
    OK = {"spam": "PASS", "virus": "PASS", "spf": "PASS", "dkim": "PASS", "dmarc": "PASS"}
    def test_block_drops_even_clean_mail(self):
        self.assertEqual(policy("block", self.OK, None), ("drop", None))
    def test_virus_drops_before_spam(self):
        self.assertEqual(policy("forward", {**self.OK, "virus": "FAIL", "spam": "FAIL"}, None), ("drop", "virus"))
    def test_spam_archives(self):
        self.assertEqual(policy("forward", {**self.OK, "spam": "FAIL"}, None), ("archive", "spam"))
    def test_dmarc_fail_with_reject_archives(self):
        self.assertEqual(policy("forward", {**self.OK, "dmarc": "FAIL"}, "reject"), ("archive", "spam"))
    def test_dmarc_fail_with_none_forwards(self):
        self.assertEqual(policy("forward", {**self.OK, "dmarc": "FAIL"}, "none"), ("forward", None))
    def test_archive_state(self):
        self.assertEqual(policy("archive", self.OK, None), ("archive", None))
    def test_gray_verdict_forwards(self):
        self.assertEqual(policy("forward", {**self.OK, "spam": "GRAY"}, None), ("forward", None))
```

- [ ] **Step 2: Run to verify failure**

Run: `cd ~/Projects/csarko.sh && python3 -m unittest discover -s mail/test -t . -v`
Expected: FAIL, `ModuleNotFoundError: No module named 'mail.lambda.mailkit'`.

- [ ] **Step 3: Implement `PROTECTED`, `Recipient`, `parse_recipient`, `policy` in `mail/lambda/mailkit.py`**

A reverse alias is recognised by a local part matching `^reply\.([a-z2-7]{12})$` (base32 lower-case alphabet, section 5.2).

- [ ] **Step 4: Run to verify pass**

Run: same command. Expected: 11 tests OK.

- [ ] **Step 5: Commit**

```bash
git add mail/lambda/__init__.py mail/lambda/mailkit.py mail/test/__init__.py mail/test/test_mailkit.py
git commit -m "Mail: recipient parsing and the alias policy"
```

---

