package io.github.weedc.bbggb;

import android.app.Notification;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.os.Parcelable;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.regex.Pattern;

/**
 * 휴대폰에 뜨는 알림(카톡 알림톡, 문자, 카드사 앱) 중 삼성카드 승인·취소 알림만 골라
 * 앱 안의 대기열에 쌓아둔다. 앱을 열면 가계부가 대기열을 읽어 '확인할 거래'로 넣는다.
 */
public class CardListenerService extends NotificationListenerService {
    static final Pattern CARD = Pattern.compile("삼성(?:카드)?\\s*\\d{4}\\s*(?:승인취소|취소|승인)");
    private static final String PREFS = "card_inbox";
    private static final String KEY = "queue";
    private static final int MAX = 500;

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        try {
            if (sbn == null || getPackageName().equals(sbn.getPackageName())) return;
            String text = textOf(sbn.getNotification());
            if (text.isEmpty() || !CARD.matcher(text).find()) return;
            if (enqueue(this, text, sbn.getPostTime())) CardInboxPlugin.notifyNew();
        } catch (Exception ignored) {
            // 알림 하나 못 읽어도 서비스는 계속 돈다
        }
    }

    static String textOf(Notification n) {
        if (n == null || n.extras == null) return "";
        Bundle x = n.extras;
        StringBuilder sb = new StringBuilder();
        CharSequence big = x.getCharSequence(Notification.EXTRA_BIG_TEXT);
        append(sb, big != null ? big : x.getCharSequence(Notification.EXTRA_TEXT));
        CharSequence[] lines = x.getCharSequenceArray(Notification.EXTRA_TEXT_LINES);
        if (lines != null) for (CharSequence l : lines) append(sb, l);
        Parcelable[] messages = x.getParcelableArray(Notification.EXTRA_MESSAGES);
        if (messages != null) for (Parcelable p : messages) if (p instanceof Bundle) append(sb, ((Bundle) p).getCharSequence("text"));
        return sb.toString().trim();
    }

    private static void append(StringBuilder sb, CharSequence s) {
        if (s == null || s.length() == 0) return;
        if (sb.length() > 0) sb.append("\n\n");
        sb.append(s);
    }

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static synchronized JSONArray read(Context c) {
        try {
            return new JSONArray(prefs(c).getString(KEY, "[]"));
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    /** 같은 글이 이미 대기 중이면 다시 넣지 않는다(문자 앱은 같은 알림을 여러 번 다시 띄운다). */
    static synchronized boolean enqueue(Context c, String text, long at) throws Exception {
        JSONArray q = read(c);
        for (int i = 0; i < q.length(); i++) if (text.equals(q.getJSONObject(i).optString("text"))) return false;
        JSONObject o = new JSONObject();
        o.put("text", text);
        o.put("at", at);
        q.put(o);
        JSONArray kept = new JSONArray();
        for (int i = Math.max(0, q.length() - MAX); i < q.length(); i++) kept.put(q.get(i));
        prefs(c).edit().putString(KEY, kept.toString()).apply();
        return true;
    }

    /** 앱이 처리한 앞쪽 count개를 지운다. 그 사이 새로 들어온 알림은 남는다. */
    static synchronized void remove(Context c, int count) {
        JSONArray q = read(c), kept = new JSONArray();
        try {
            for (int i = Math.max(0, count); i < q.length(); i++) kept.put(q.get(i));
        } catch (Exception ignored) {
            // 망가진 항목은 버린다
        }
        prefs(c).edit().putString(KEY, kept.toString()).apply();
    }
}
