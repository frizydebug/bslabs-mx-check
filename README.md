# Mailbox checker

Checks whether mailboxes exist by asking the receiving mail server, then hangs up before any message is sent.

This repository holds code only. Address lists and results never live here: each run fetches an encrypted batch
from a private store, and writes encrypted results back to it. Logs show counts only, and a run fails if any line
of its output looks like an email address. Only the repository owner can start a run.
