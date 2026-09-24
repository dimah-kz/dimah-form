---
packages:
  group:dimah-form: major
---

### Reject unknown keys inside `meta.scoring`

`meta.scoring` on the form, field, and option is a closed object. A key the scoring schemas do not declare (`lable`, `extra`, …) fails `dimahForm()` init, `saveForm`, and live form reads. Keys beside `scoring` (`locale`, `placeholder`) are unchanged. `readScoringFormMeta` / `readScoringFieldMeta` still ignore unknown keys on historical snapshots.
