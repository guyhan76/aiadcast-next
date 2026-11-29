package com.selluplabs.aiadcast.next;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import java.util.concurrent.atomic.AtomicReference;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.util.Arrays;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.CountDownLatch;
import org.json.JSONObject;

/** Exercises the installed Preview's production batch handler and reopens the published gallery entries. */
public final class DownloadInstrumentation extends Instrumentation {
    @Override public void onCreate(Bundle args) { super.onCreate(args); start(); }

    @Override public void onStart() {
        Bundle result = new Bundle();
        try {
            Intent launch = new Intent(getTargetContext(), MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            MainActivity activity = (MainActivity) startActivitySync(launch);
            String owner = "download-test-" + UUID.randomUUID();
            Method context = MainActivity.class.getDeclaredMethod("exportContext", String.class);
            Method receive = MainActivity.class.getDeclaredMethod("receiveBatch", JSONObject.class);
            Field executor = MainActivity.class.getDeclaredField("io");
            context.setAccessible(true);
            receive.setAccessible(true);
            executor.setAccessible(true);

            Bitmap image = Bitmap.createBitmap(8, 6, Bitmap.Config.ARGB_8888);
            image.eraseColor(0xff134abc);
            String[] extensions = {"png", "jpg", "webp"};
            String[] mimes = {"image/png", "image/jpeg", "image/webp"};
            Bitmap.CompressFormat[] formats = {Bitmap.CompressFormat.PNG, Bitmap.CompressFormat.JPEG, Bitmap.CompressFormat.WEBP};
            byte[][] bytes = new byte[3][];
            String[] names = new String[3];
            for (int i = 0; i < 3; i++) {
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                if (!image.compress(formats[i], 94, out)) throw new AssertionError("encode");
                bytes[i] = out.toByteArray();
                names[i] = "aiadcast-" + UUID.randomUUID().toString().substring(0, 8) + "-01." + extensions[i];
            }
            // A single tap, then a second transaction containing two files.
            runOnMainSync(() -> {
                try {
                    context.invoke(activity, owner);
                    for (int start : new int[]{0, 1}) {
                        String id = UUID.randomUUID().toString();
                        int count = start == 0 ? 1 : 2;
                        receive.invoke(activity, message(id, owner, "begin").put("mode", "save").put("count", count));
                        for (int i = 0; i < count; i++)
                            receive.invoke(activity, message(id, owner, "file").put("index", i).put("name", names[start + i])
                                .put("base64", Base64.encodeToString(bytes[start + i], Base64.NO_WRAP)));
                        receive.invoke(activity, message(id, owner, "finish"));
                    }
                } catch (Exception e) { throw new IllegalStateException(e); }
            });
            ((ExecutorService) executor.get(activity)).submit(() -> {}).get(30, TimeUnit.SECONDS);
            for (int i = 0; i < 3; i++) verify(activity.getContentResolver(), names[i], mimes[i], bytes[i]);
            verifyShare(activity, receive, (ExecutorService) executor.get(activity), owner, extensions, bytes, 1);
            verifyShare(activity, receive, (ExecutorService) executor.get(activity), owner, extensions, bytes, 12);
            result.putString("share", "single JPEG and 12 mixed originals reopened from chooser");
            verifyPrecisionPicker(activity);
            result.putString("picker", "photos and JSON in one document picker");
            waitForIdleSync();
            verifyMixedMediaPicker(activity);
            result.putString("mixed_picker", "multiple photo and video URIs delivered to WebView");
            runOnMainSync(activity::finish);
            result.putString("files", "3 originals reopened from Pictures/aiadcast");
            finish(Activity.RESULT_OK, result);
        } catch (Throwable failure) {
            result.putString("failure", android.util.Log.getStackTraceString(failure));
            finish(Activity.RESULT_CANCELED, result);
        }
    }
    private void verifyShare(MainActivity activity, Method receive, ExecutorService io, String owner,
                             String[] extensions, byte[][] originals, int count) throws Exception {
        AtomicReference<Intent> launched = new AtomicReference<>();
        ActivityMonitor monitor = new ActivityMonitor() {
            @Override public ActivityResult onStartActivity(Intent intent) {
                launched.set(new Intent(intent));
                return new ActivityResult(Activity.RESULT_CANCELED, null);
            }
        };
        addMonitor(monitor);
        try {
            String id = UUID.randomUUID().toString();
            receive.invoke(activity, message(id, owner, "begin").put("mode", "share").put("count", count));
            for (int i = 0; i < count; i++) {
                int kind = (i + 1) % originals.length;
                String name = "aiadcast-" + UUID.randomUUID().toString().substring(0, 8) + "-01." + extensions[kind];
                receive.invoke(activity, message(id, owner, "file").put("index", i).put("name", name)
                    .put("base64", Base64.encodeToString(originals[kind], Base64.NO_WRAP)));
            }
            receive.invoke(activity, message(id, owner, "finish"));
            io.submit(() -> {}).get(30, TimeUnit.SECONDS);
            waitForIdleSync();
        } finally { removeMonitor(monitor); }
        Intent chooser = launched.get();
        if (chooser == null || !Intent.ACTION_CHOOSER.equals(chooser.getAction())) throw new AssertionError("missing chooser");
        Intent send = chooser.getParcelableExtra(Intent.EXTRA_INTENT);
        String action = count == 1 ? Intent.ACTION_SEND : Intent.ACTION_SEND_MULTIPLE;
        String mime = count == 1 ? "image/jpeg" : "image/*";
        if (send == null || !action.equals(send.getAction()) || !mime.equals(send.getType()) ||
            (send.getFlags() & Intent.FLAG_GRANT_READ_URI_PERMISSION) == 0 ||
            send.getClipData() == null || send.getClipData().getItemCount() != count) throw new AssertionError("wrong share payload");
        java.util.List<Uri> streams = count == 1 ? java.util.Collections.singletonList((Uri) send.getParcelableExtra(Intent.EXTRA_STREAM))
            : send.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
        if (streams == null || streams.size() != count) throw new AssertionError("missing streams");
        for (int i = 0; i < count; i++) {
            Uri uri = streams.get(i);
            if (!uri.equals(send.getClipData().getItemAt(i).getUri())) throw new AssertionError("wrong stream URI");
            try (InputStream in = activity.getContentResolver().openInputStream(uri)) {
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] buffer = new byte[4096]; int n;
                while ((n = in.read(buffer)) != -1) out.write(buffer, 0, n);
                if (!Arrays.equals(out.toByteArray(), originals[(i + 1) % originals.length])) throw new AssertionError("wrong shared bytes");
            }
        }
    }
    private void verifyPrecisionPicker(MainActivity activity) throws Exception {
        Field field = MainActivity.class.getDeclaredField("webView");
        field.setAccessible(true);
        WebView webView = (WebView) field.get(activity);
        AtomicReference<Intent> launched = new AtomicReference<>();
        ActivityMonitor monitor = new ActivityMonitor() {
            @Override public ActivityResult onStartActivity(Intent intent) {
                launched.set(new Intent(intent));
                return new ActivityResult(Activity.RESULT_CANCELED, null);
            }
        };
        addMonitor(monitor);
        try {
            runOnMainSync(() -> webView.getWebChromeClient().onShowFileChooser(webView, ignored -> {}, new WebChromeClient.FileChooserParams() {
                @Override public int getMode() { return MODE_OPEN; }
                @Override public String[] getAcceptTypes() { return new String[]{"image/png", "image/jpeg", "image/webp", "application/json", ".json"}; }
                @Override public boolean isCaptureEnabled() { return false; }
                @Override public CharSequence getTitle() { return null; }
                @Override public String getFilenameHint() { return null; }
                @Override public Intent createIntent() { return new Intent(Intent.ACTION_GET_CONTENT); }
            }));
        } finally { removeMonitor(monitor); }
        Intent intent = launched.get();
        if (intent == null || !Intent.ACTION_OPEN_DOCUMENT.equals(intent.getAction()) || !"*/*".equals(intent.getType())
                || intent.getBooleanExtra(Intent.EXTRA_ALLOW_MULTIPLE, true) || !intent.hasCategory(Intent.CATEGORY_OPENABLE))
            throw new AssertionError("Expected a single document picker for photos and backups");
        String[] types = intent.getStringArrayExtra(Intent.EXTRA_MIME_TYPES);
        if (types == null || !Arrays.asList(types).containsAll(Arrays.asList("application/json", "image/png", "image/jpeg", "image/webp")))
            throw new AssertionError("Missing supported photo or backup types");
    }

    private void verifyMixedMediaPicker(MainActivity activity) throws Exception {
        Field field = MainActivity.class.getDeclaredField("webView");
        field.setAccessible(true);
        WebView webView = (WebView) field.get(activity);
        Uri[] expected = {Uri.parse("content://media/picker/photo1"), Uri.parse("content://media/picker/video2"), Uri.parse("content://media/picker/photo3")};
        AtomicReference<Intent> launched = new AtomicReference<>();
        AtomicReference<Uri[]> delivered = new AtomicReference<>();
        CountDownLatch received = new CountDownLatch(1);
        ActivityMonitor monitor = new ActivityMonitor() {
            @Override public ActivityResult onStartActivity(Intent intent) {
                launched.set(new Intent(intent));
                Intent data = new Intent().setData(expected[0]);
                ClipData clip = ClipData.newRawUri("mixed media", expected[0]);
                clip.addItem(new ClipData.Item(expected[1]));
                clip.addItem(new ClipData.Item(expected[2]));
                data.setClipData(clip);
                return new ActivityResult(Activity.RESULT_OK, data);
            }
        };
        addMonitor(monitor);
        try {
            runOnMainSync(() -> webView.getWebChromeClient().onShowFileChooser(webView, values -> {
                delivered.set(values);
                received.countDown();
            }, new WebChromeClient.FileChooserParams() {
                @Override public int getMode() { return MODE_OPEN_MULTIPLE; }
                @Override public String[] getAcceptTypes() { return new String[]{"image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm,.jpg,.jpeg,.png,.webp,.mp4,.mov,.webm"}; }
                @Override public boolean isCaptureEnabled() { return false; }
                @Override public CharSequence getTitle() { return null; }
                @Override public String getFilenameHint() { return null; }
                @Override public Intent createIntent() { return new Intent(Intent.ACTION_GET_CONTENT); }
            }));
            if (!received.await(10, TimeUnit.SECONDS)) throw new AssertionError("mixed picker result not delivered");
        } finally { removeMonitor(monitor); }
        Intent intent = launched.get();
        if (intent == null) throw new AssertionError("missing media picker");
        if (Build.VERSION.SDK_INT >= 33 && MediaStore.getPickImagesMaxLimit() > 1) {
            if (!MediaStore.ACTION_PICK_IMAGES.equals(intent.getAction()) || intent.getType() != null ||
                intent.getIntExtra(MediaStore.EXTRA_PICK_IMAGES_MAX, 0) != Math.min(10, MediaStore.getPickImagesMaxLimit()))
                throw new AssertionError("expected multi-select system picker for both photos and videos");
        } else if (!Intent.ACTION_OPEN_DOCUMENT.equals(intent.getAction()) || !intent.getBooleanExtra(Intent.EXTRA_ALLOW_MULTIPLE, false)) {
            throw new AssertionError("expected multi-select document picker fallback");
        }
        if (!Arrays.equals(expected, delivered.get())) throw new AssertionError("mixed media selection was lost or reordered");
    }

    private static JSONObject message(String id, String owner, String op) throws Exception {
        return new JSONObject().put("id", id).put("owner", owner).put("op", op);
    }
    private static void verify(ContentResolver resolver, String name, String mime, byte[] expected) throws Exception {
        Uri gallery = MediaStore.Images.Media.EXTERNAL_CONTENT_URI;
        String[] columns = {"_id", "mime_type", "relative_path", "is_pending"};
        try (Cursor rows = resolver.query(gallery, columns, "_display_name=?", new String[]{name}, null)) {
            if (rows == null || !rows.moveToFirst()) throw new AssertionError("missing " + name);
            if (!mime.equals(rows.getString(1)) || !"Pictures/aiadcast/".equals(rows.getString(2)) || rows.getInt(3) != 0)
                throw new AssertionError("unpublished or wrong location: " + name);
            Uri item = ContentUris.withAppendedId(gallery, rows.getLong(0));
            try (InputStream input = resolver.openInputStream(item)) {
                ByteArrayOutputStream buffer = new ByteArrayOutputStream();
                byte[] chunk = new byte[4096];
                int length;
                while ((length = input.read(chunk)) != -1) buffer.write(chunk, 0, length);
                byte[] actual = buffer.toByteArray();
                Bitmap decoded = BitmapFactory.decodeByteArray(actual, 0, actual.length);
                if (!Arrays.equals(expected, actual) || decoded == null || decoded.getWidth() != 8 || decoded.getHeight() != 6)
                    throw new AssertionError("wrong original: " + name);
            } finally { resolver.delete(item, null, null); }
        }
    }
}
