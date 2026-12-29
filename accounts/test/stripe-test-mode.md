# The first purchases in Stripe's test mode

What only Stripe itself can show, tried with its published test cards: the sample on the test copy
(`https://accounts-test.csarko.sh`), and the service on a Mac with the same Stripe account for what need not be
online. No real money moves there. Tried on 2026-12-29, in Chrome on a Mac.

| Try | What came of it |
|---|---|
| A US and a German card | Good. Both pay $2.99. Of it, Stripe's page names $0.28 sales tax in Washington state and $0.48 VAT in Germany. The restricted key is enough for all that is tried here |
| A typed email address | Good. Stripe's page shows it and does not let it be changed |
| `account` on the finished checkout | Good. It can be read, changed and removed |
| Refund by the button | Good, before the start in the US and after it in Germany. The refund carries `by`, and the mail that confirms it was there after a second |
| A refund that fails (`5126`) | Good. Stripe says so about three minutes later: the title opens again, the profile says why, and an alert line names the order |
| A US purchase that was started | Good. No button, and the line that says since when |
| The country of a payment | Good with cards: it is the billing country. **Not tried:** Link, Apple Pay, Google Pay |
| Our refund rule or our terms on Stripe's page | Stripe refuses a text of ours beside or below its button under Managed Payments. A box for our terms needs their address in the Stripe account's public details. Ours above the button is enough |
| Dispute (`0259`), inquiry (`1976`) | Good. The dispute locks the title at once, the inquiry leaves it open, and both messages arrive |
| Fraud warning (`5423`) | Good. The title stays open, and an alert line names the order |
| No message from Stripe at all | Good. The page that the buyer comes back to opens the title |
| Finding a payment at Stripe | Good for cards: Stripe's list of payments shows time, amount, last four digits and wallet. **Not tried:** a wallet and a bank account |
| Tax in the balance | As expected: the tax is a part of Stripe's fee. In the US $0.67, of it $0.28 tax and $0.39 for the card; in Germany $0.48 tax and $0.43 for the card. A refund brings the tax back and not the rest. A dispute takes the price and $15 more. Stripe's own share for Managed Payments does not show in the test mode's balance |
| A code right after the service has woken up | **Not seen yet:** after 19 quiet minutes the service was still awake. A code took five seconds from the press to the mailbox |
| A made-up address at Gmail | Good. The page said after ten seconds that the address takes no mail |
| Real addresses at Gmail, Outlook, iCloud and Yahoo | **Not tried.** It needs mailboxes whose owners have agreed |

## What did not work: the paid files in a browser

The ticket was right and `curl` got every file, but no browser was allowed to read one. CloudFront's ready-made
rule for other sites leaves its header off as soon as a request carries a header that the rule does not list, and
browsers send `Priority` with every fetch. A small function of our own sets the header instead
(`_infra/files-readable.js`). A check that is to find this asks as a browser does:

```bash
curl -sI -H 'Origin: https://games.csarko.sh' -H 'Priority: u=1, i' '<address of a file, with its ticket>'
```

`access-control-allow-origin: *` has to be in the answer. **Mended online the same day:** whole files, parts of a
file and answers from the cache all carry it, and nothing opens without a ticket. On the sample's own page Chrome,
Firefox and a WebKit view on a Mac read the paid text and load the paid film. Somebody who had bought the sample
pressed **Carry on**, read the text and saw the film to its end. **Not tried:** the phones (the purchase part of
`phones.md`).
