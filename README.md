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

## 안드로이드 앱 (APK)
- `main`에 `app/` 변경을 푸시하면 GitHub Actions(**안드로이드 앱 만들기**)가 APK를 만들어 Releases에 올립니다.
- 휴대폰 설치 주소(항상 최신): https://github.com/weedc/BBGGB/releases/latest/download/bbggb.apk
- 앱만 할 수 있는 것: 카드 알림 자동 수집(알림 접근 권한), 휴대폰의 지난 카드 문자 가져오기(문자 읽기 권한).
- 서명 키는 저장소에 넣지 않고 GitHub Secret `ANDROID_KEYSTORE`(p12 파일을 base64로 바꾼 값)로 넣습니다. 같은 키여야 새 버전이 기존 앱 위에 덮어 설치되고 기록이 남으니 키 파일을 잃어버리지 마세요.
- 안드로이드 코드: `app/android/app/src/main/java/io/github/weedc/bbggb/` (CardListenerService = 알림 수집, CardInboxPlugin = 화면과 연결)
