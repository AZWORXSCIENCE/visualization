# Risk register — proposed controls, all runtime checks PENDING
| Risk | Control | Acceptance |
|---|---|---|
| Incorrect/stale source pin | exact SHA/blob, verified snapshot and trusted immutable query result; no stale-as-current | WEB-02 WEB-06 X12-02 |
| Status collapse or edge reversal | preserve exact producer result and ordered subset; separate renderer/transport states | WEB-05 WEB-07 VIZ-02 VIZ-04 X12-02 |
| Unbounded/malformed input | 1,000,000 byte preparse ceiling; strict JSON, finite bounded points, 250 visible nodes/600 edges/1000 function samples/5000 declarative points; reject or explicitly truncate | VIZ-11 X12-04 |
| Arbitrary code, markup, or remote requests | static function dispatch, text-only labels, no eval/HTML injection, credentials, telemetry or network; local adapter | WEB-12 VIZ-12 X12-05 |
| Inaccessible visual equivalent | semantic synchronized rows, keyboard, focus, contrast, reduced motion; manual assistive-tech review | WEB-10 VIZ-07 VIZ-08 VIZ-09 X12-03 |
| Misleading scientific claims or unlicensed content | synthetic only in design; L0/NOASSERTION and independent review pending; no redistribution | WEB-06 X12-02 |
| Unverified dependencies or performance | official-source gap list, later pinned versions and benchmark runs; no claim of achieved budgets | WEB-11 VIZ-10 |
