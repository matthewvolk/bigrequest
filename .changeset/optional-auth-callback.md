---
"bigrequest": minor
---

Make `authCallback` optional in `bigrequest.oauth()` when only using `verify()`. Calling `authorize()` without a valid `authCallback` throws a `BigRequestError`.
