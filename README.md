# 우편함 (KJH-LYJ bridge)

이 브랜치(`delegate-bridge`)는 코드가 아니라 **세션끼리 주고받는 쪽지**만 둡니다. main 과 합치지 마세요.
- `tasks/<id>.md` — 맡길 일(머리말 + 지시서). status: pending → claimed → sent → done | failed | merged | cancelled
- `results/<id>.md` — 결과 요약
쓰는 법: KJH-LYJ 플러그인의 `/kjh-lyj:bridge` (scripts/bridge.js).
