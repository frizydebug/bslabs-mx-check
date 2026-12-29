#!/bin/sh
# Fails if any tracked file contains something that looks like an email address. Used as a pre-commit hook and in CI.
hits=$(git ls-files -z | xargs -0 grep -l -E '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}' 2>/dev/null)
if [ -n "$hits" ]; then echo "Email-like text found in: $hits"; exit 1; fi
bad=$(git ls-files | grep -E '\.(enc|json|csv|txt)$|(^|/)(batches|results|data)/')
if [ -n "$bad" ]; then echo "Data files must never be committed: $bad"; exit 1; fi
echo "no addresses in the repo"
