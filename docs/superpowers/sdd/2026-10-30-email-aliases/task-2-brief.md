### Task 2: Building the forward

**Files:**
- Modify: `mail/lambda/mailkit.py`
- Create: `mail/test/fixtures/plain.eml`, `mail/test/fixtures/html-attachment.eml`, `mail/test/fixtures/reply-to.eml`
- Test: `mail/test/test_mailkit.py`

**Interfaces:**
- Produces:
  - `summary(raw: bytes) -> dict`: `{"from": str, "from_name": str, "to": list[str], "subject": str, "date": str (RFC 2822 as found, "" if none), "message_id": str, "size": int, "reply_to": str | None}`. `from` and `reply_to` are bare addresses, lower-cased.
  - `build_forward(raw: bytes, *, alias_local: str, base_domain: str, owner: str, reverse_alias: str, verdicts: dict[str, str]) -> bytes`: spec section 5.1 step 4 exactly. `From:` is `"<from_name or from> via <base_domain>" <alias_local@base_domain>`; `Reply-To:` is `reverse_alias`; `To:` becomes `owner`; adds `X-Original-From`, `X-Original-To` (the original `To:` header verbatim), `X-Alias: <alias_local>`, `X-SES-Verdicts: spam=PASS virus=PASS spf=... dkim=... dmarc=...`, and `X-Original-Reply-To` when there was one; removes `Return-Path`, `DKIM-Signature`, `Received`, `ARC-*`, `Authentication-Results`; keeps every other header and the whole body untouched (same `Content-Type` boundary bytes).

Fixtures: `plain.eml` is a text/plain message from `"Ada Example" <ada@example.com>` to `hello@csarko.sh`, with `Message-ID`, `Date`, two `Received:` lines, a `DKIM-Signature` and `Return-Path`. `html-attachment.eml` is multipart/mixed with a text/html part and a 2 KB base64 PDF attachment, `From: bob@example.com` (no display name), `To: hello@csarko.sh, other@example.org`. `reply-to.eml` is `plain.eml` with `Reply-To: list-bounces@example.com` and `In-Reply-To`/`References` set. Write them by hand; no real addresses.

- [ ] **Step 1: Write the failing tests**

```python
class Summary(unittest.TestCase):
    def test_plain(self):
        s = summary(FIX["plain"])
        self.assertEqual((s["from"], s["from_name"], s["subject"]), ("ada@example.com", "Ada Example", "Hello there"))
        self.assertEqual(s["size"], len(FIX["plain"]))
    def test_reply_to_is_bare_lowercase(self):
        self.assertEqual(summary(FIX["reply-to"])["reply_to"], "list-bounces@example.com")

class BuildForward(unittest.TestCase):
    ARGS = dict(alias_local="hello", base_domain="csarko.sh", owner="owner@example.net",
                reverse_alias="reply.abc234def567@csarko.sh", verdicts={"spam": "PASS", "virus": "PASS", "spf": "PASS", "dkim": "PASS", "dmarc": "PASS"})
    def test_from_is_alias_with_via_name(self):
        m = parse(build_forward(FIX["plain"], **self.ARGS))
        self.assertEqual(m["From"], '"Ada Example via csarko.sh" <hello@csarko.sh>')
    def test_no_display_name_uses_address(self):
        m = parse(build_forward(FIX["html-attachment"], **self.ARGS))
        self.assertEqual(m["From"], '"bob@example.com via csarko.sh" <hello@csarko.sh>')
    def test_reply_to_is_reverse_alias_and_original_kept(self):
        m = parse(build_forward(FIX["reply-to"], **self.ARGS))
        self.assertEqual(m["Reply-To"], "reply.abc234def567@csarko.sh")
        self.assertEqual(m["X-Original-Reply-To"], "list-bounces@example.com")
    def test_stripped_and_added_headers(self):
        m = parse(build_forward(FIX["plain"], **self.ARGS))
        for h in ("Return-Path", "DKIM-Signature", "Received", "Authentication-Results"):
            self.assertIsNone(m[h], h)
        self.assertEqual(m["To"], "owner@example.net")
        self.assertEqual(m["X-Original-From"], '"Ada Example" <ada@example.com>')
        self.assertEqual(m["X-Alias"], "hello")
        self.assertEqual(m["X-SES-Verdicts"], "spam=PASS virus=PASS spf=PASS dkim=PASS dmarc=PASS")
    def test_thread_headers_and_body_untouched(self):
        orig, m = parse(FIX["reply-to"]), parse(build_forward(FIX["reply-to"], **self.ARGS))
        for h in ("Message-ID", "In-Reply-To", "References", "Date", "Subject"):
            self.assertEqual(m[h], orig[h], h)
        self.assertEqual(m.get_payload(), orig.get_payload())
    def test_attachment_bytes_identical(self):
        orig, m = parse(FIX["html-attachment"]), parse(build_forward(FIX["html-attachment"], **self.ARGS))
        self.assertEqual([p.get_payload() for p in m.walk()], [p.get_payload() for p in orig.walk()])
```

`FIX` loads each fixture as bytes; `parse` is `email.message_from_bytes` with `policy=email.policy.default`.

- [ ] **Step 2: Run to verify failure**

Run: `python3 -m unittest mail.test.test_mailkit -v`. Expected: FAIL, `summary`/`build_forward` not defined.

- [ ] **Step 3: Implement `summary` and `build_forward`**

Rewrite headers on the parsed `EmailMessage` (`email.policy.SMTP` for output, `replace_header`/`del`/`add_header`) and return `message.as_bytes()`. Do not re-encode parts: never call `set_content` on an existing message.

- [ ] **Step 4: Run to verify pass**

Expected: all tests OK.

- [ ] **Step 5: Commit**

```bash
git add mail/lambda/mailkit.py mail/test/fixtures mail/test/test_mailkit.py
git commit -m "Mail: build the forward, summary of a message"
```

---

