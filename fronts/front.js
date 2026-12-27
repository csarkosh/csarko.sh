// The account's mark in the bar, drawn by the account site's own script (accounts/CONTRACT.md). The page is
// whole without it: where the script does not come, the mark's place stays empty and nothing is said.
const slot = document.getElementById('mark');
import('__ACCOUNT_JS__').then((account) => account.mark(slot.dataset.title, slot)).catch(() => {});
