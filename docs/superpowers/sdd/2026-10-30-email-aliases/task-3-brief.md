### Task 3: Reverse aliases: token, owner check, rebuilt reply

**Files:**
- Modify: `mail/lambda/mailkit.py`
- Create: `mail/test/fixtures/gmail-reply.eml`
- Test: `mail/test/test_mailkit.py`

**Interfaces:**
- Produces:
  - `mint_token() -> str`: 12 characters from `abcdefghijklmnopqrstuvwxyz234567` via `secrets.choice`.
  - `is_owner(mail: dict, receipt: dict, raw: bytes, owner: str) -> bool`: `mail["source"]` (SES envelope sender), the `From:` header address, both lower-cased, equal `owner`, and `receipt["dmarcVerdict"]["status"] == "PASS"`.
  - `build_reply(raw: bytes, *, alias_local: str, domain: str, alias_name: str | None, external: str) -> bytes`: spec 5.2 step 2. New message with `From:` `alias_local@domain` (or `"alias_name" <alias_local@domain>`), `To: external`, `Subject`, `In-Reply-To`, `References`, `Date`, `MIME-Version`, `Content-Type` (and the body, parts and attachments) copied; a fresh `Message-ID` `<uuid4@domain>`; no other header survives (no `Received`, `X-Google-*`, `X-Gm-*`, `DKIM-Signature`, `Return-Path`, `Reply-To`, `Cc`, `Bcc`, original `Message-ID`).

`gmail-reply.eml`: a Gmail-shaped multipart/alternative message `From: Owner <owner@example.net>` to `reply.abc234def567@csarko.sh`, with `X-Google-DKIM-Signature`, `X-Gm-Message-State`, `DKIM-Signature`, three `Received:` lines, `Message-ID: <...@mail.gmail.com>`, `In-Reply-To`, `References`, `Cc: friend@example.org`.

- [ ] **Step 1: Write the failing tests**

```python
class Tokens(unittest.TestCase):
    def test_shape(self):
        t = mint_token()
        self.assertRegex(t, r"^[a-z2-7]{12}$")
        self.assertNotEqual(t, mint_token())

class IsOwner(unittest.TestCase):
    MAIL = {"source": "owner@example.net"}
    def test_all_three_conditions(self):
        self.assertTrue(is_owner(self.MAIL, {"dmarcVerdict": {"status": "PASS"}}, FIX["gmail-reply"], "owner@example.net"))
    def test_dmarc_fail_is_not_owner(self):
        self.assertFalse(is_owner(self.MAIL, {"dmarcVerdict": {"status": "FAIL"}}, FIX["gmail-reply"], "owner@example.net"))
    def test_envelope_mismatch_is_not_owner(self):
        self.assertFalse(is_owner({"source": "bounce@example.com"}, {"dmarcVerdict": {"status": "PASS"}}, FIX["gmail-reply"], "owner@example.net"))
    def test_header_mismatch_is_not_owner(self):
        self.assertFalse(is_owner(self.MAIL, {"dmarcVerdict": {"status": "PASS"}}, FIX["plain"], "owner@example.net"))

class BuildReply(unittest.TestCase):
    def built(self, name=None):
        return parse(build_reply(FIX["gmail-reply"], alias_local="hello", domain="csarko.sh", alias_name=name, external="ada@example.com"))
    def test_from_and_to(self):
        m = self.built()
        self.assertEqual((m["From"], m["To"]), ("hello@csarko.sh", "ada@example.com"))
        self.assertEqual(self.built("Tips")["From"], "Tips <hello@csarko.sh>")
    def test_gmail_headers_gone(self):
        m = self.built()
        self.assertEqual([k for k in m.keys() if k.lower().startswith(("x-", "received", "dkim", "return-path", "cc", "reply-to"))], [])
        self.assertTrue(m["Message-ID"].endswith("@csarko.sh>"))
        self.assertNotIn("mail.gmail.com", m["Message-ID"])
    def test_thread_and_body_kept(self):
        orig, m = parse(FIX["gmail-reply"]), self.built()
        for h in ("Subject", "In-Reply-To", "References", "Date"):
            self.assertEqual(m[h], orig[h], h)
        self.assertEqual([p.get_payload() for p in m.walk()], [p.get_payload() for p in orig.walk()])
```

- [ ] **Step 2: Run to verify failure.** Expected: FAIL, names not defined.

- [ ] **Step 3: Implement `mint_token`, `is_owner`, `build_reply`**

`build_reply` keeps an allow-list of headers (`Subject`, `In-Reply-To`, `References`, `Date`, `MIME-Version`, `Content-Type`, `Content-Transfer-Encoding`) and deletes every other header from a copy of the parsed message, then sets `From`, `To`, `Message-ID`.

- [ ] **Step 4: Run to verify pass.** Expected: all OK.

- [ ] **Step 5: Commit**

```bash
git add mail/lambda/mailkit.py mail/test/fixtures/gmail-reply.eml mail/test/test_mailkit.py
git commit -m "Mail: reverse aliases, the owner check, the rebuilt reply"
```

---

