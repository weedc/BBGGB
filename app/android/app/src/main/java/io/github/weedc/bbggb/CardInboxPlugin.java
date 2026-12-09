package io.github.weedc.bbggb;

import android.Manifest;
import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;

import androidx.core.app.NotificationManagerCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

/** 가계부 화면(자바스크립트)에서 쓰는 카드 알림·문자 기능 */
@CapacitorPlugin(
    name = "CardInbox",
    permissions = { @Permission(alias = "sms", strings = { Manifest.permission.READ_SMS }) }
)
public class CardInboxPlugin extends Plugin {
    private static volatile CardInboxPlugin current;

    @Override
    public void load() {
        current = this;
    }

    static void notifyNew() {
        final CardInboxPlugin p = current;
        if (p == null) return;
        new Handler(Looper.getMainLooper()).post(() -> p.notifyListeners("cardNotification", new JSObject()));
    }

    private boolean listenerEnabled() {
        return NotificationManagerCompat.getEnabledListenerPackages(getContext()).contains(getContext().getPackageName());
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject r = new JSObject();
        r.put("listener", listenerEnabled());
        r.put("sms", getPermissionState("sms") == PermissionState.GRANTED);
        call.resolve(r);
    }

    @PluginMethod
    public void openListenerSettings(PluginCall call) {
        Intent i = new Intent("android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS");
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(i);
        call.resolve();
    }

    @PluginMethod
    public void pending(PluginCall call) {
        JSObject r = new JSObject();
        r.put("items", CardListenerService.read(getContext()));
        call.resolve(r);
    }

    @PluginMethod
    public void clear(PluginCall call) {
        CardListenerService.remove(getContext(), call.getInt("count", 0));
        call.resolve();
    }

    @PluginMethod
    public void readSms(PluginCall call) {
        if (getPermissionState("sms") != PermissionState.GRANTED) {
            requestPermissionForAlias("sms", call, "smsPermissionDone");
            return;
        }
        readSmsNow(call);
    }

    @PermissionCallback
    private void smsPermissionDone(PluginCall call) {
        if (getPermissionState("sms") == PermissionState.GRANTED) readSmsNow(call);
        else call.reject("문자 읽기를 허용해야 지난 문자를 가져올 수 있어요.");
    }

    private void readSmsNow(final PluginCall call) {
        final int days = call.getInt("days", 400);
        new Thread(() -> {
            try {
                long since = System.currentTimeMillis() - days * 86400000L;
                JSArray items = new JSArray();
                readShort(items, since);
                try {
                    readLong(items, since);
                } catch (Exception ignored) {
                    // 긴 문자 저장소를 못 열어도 일반 문자는 돌려준다
                }
                JSObject r = new JSObject();
                r.put("items", items);
                call.resolve(r);
            } catch (Exception e) {
                call.reject("문자를 읽지 못했어요: " + e.getMessage());
            }
        }).start();
    }

    private static void add(JSArray items, String body, long at) {
        if (body == null || !CardListenerService.CARD.matcher(body).find()) return;
        JSObject o = new JSObject();
        o.put("text", body);
        o.put("at", at);
        items.put(o);
    }

    /** 일반 문자(SMS) */
    private void readShort(JSArray items, long since) {
        ContentResolver cr = getContext().getContentResolver();
        try (Cursor c = cr.query(Uri.parse("content://sms/inbox"), new String[] { "body", "date" },
                "date >= ?", new String[] { String.valueOf(since) }, "date DESC")) {
            if (c == null) return;
            while (c.moveToNext()) add(items, c.getString(0), c.getLong(1));
        }
    }

    /** 긴 문자(LMS) — 누적금액이 붙은 카드 문자는 대부분 이쪽으로 저장된다 */
    private void readLong(JSArray items, long since) {
        ContentResolver cr = getContext().getContentResolver();
        try (Cursor c = cr.query(Uri.parse("content://mms/inbox"), new String[] { "_id", "date" },
                "date >= ?", new String[] { String.valueOf(since / 1000) }, "date DESC")) {
            if (c == null) return;
            while (c.moveToNext()) {
                String id = c.getString(0);
                long at = c.getLong(1) * 1000L;
                StringBuilder sb = new StringBuilder();
                try (Cursor p = cr.query(Uri.parse("content://mms/part"), new String[] { "_id", "ct", "text", "_data" },
                        "mid = ?", new String[] { id }, null)) {
                    if (p == null) continue;
                    while (p.moveToNext()) {
                        if (!"text/plain".equals(p.getString(1))) continue;
                        String t = p.getString(2);
                        if (t == null && p.getString(3) != null) t = readPart(cr, p.getString(0));
                        if (t != null) sb.append(t);
                    }
                } catch (Exception ignored) {
                    // 읽지 못한 문자 하나는 건너뛴다
                }
                add(items, sb.toString(), at);
            }
        }
    }

    private static String readPart(ContentResolver cr, String partId) {
        try (InputStream in = cr.openInputStream(Uri.parse("content://mms/part/" + partId))) {
            if (in == null) return null;
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        } catch (Exception e) {
            return null;
        }
    }
}
