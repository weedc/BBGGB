# 우리집 가계부 (BBGGB)

- **앱 주소:** GitHub Pages가 루트의 `index.html`을 그대로 보여줍니다. (Settings → Pages: main / root)
- **소스:** `app/` (React + Vite). 서버는 `app/apps-script/Code.gs` (구글 시트 Apps Script).

## 고친 뒤 앱 주소에 반영하기
```bash
cd app
npm ci
npm test
npm run pages   # 루트 index.html을 새로 만듦
```
그다음 `index.html`과 바뀐 소스를 커밋·푸시하면 1~2분 뒤 앱 주소에 반영됩니다.

서버(Code.gs)를 고친 경우엔 Apps Script 편집기에 붙여넣고 **배포 관리 → 새 버전**으로 다시 배포해야 합니다.
