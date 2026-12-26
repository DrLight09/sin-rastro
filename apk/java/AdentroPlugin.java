package io.github.drlight09.adentro;

import android.app.Activity;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import android.view.WindowManager;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts.StartActivityForResult;
import com.getcapacitor.BridgeWebChromeClient;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.List;

/* Carpetas y archivos compartidos llegan a la página por su propio selector de archivos:
   son File reales que se leen bajo demanda, sin copiar nada a memoria ni al almacenamiento. */
@CapacitorPlugin(name = "Adentro")
public class AdentroPlugin extends Plugin {
    private static final int LIMIT = 20000;
    private ActivityResultLauncher<Intent> tree;
    private ValueCallback<Uri[]> waiting;
    private final List<String> paths = new ArrayList<>();
    private final List<String> docs = new ArrayList<>();
    private final java.util.Set<String> picked = java.util.concurrent.ConcurrentHashMap.newKeySet();   // solo se borra lo elegido aquí
    private volatile boolean cancelled;
    private volatile Uri[] restoring = new Uri[0];
    private final List<Uri> shared = new ArrayList<>();

    @Override
    public void load() {
        tree = getActivity().registerForActivityResult(new StartActivityForResult(), result -> {
            Intent data = result.getData();
            if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
                deliver(null);
                return;
            }
            Uri root = data.getData();
            try {   // el permiso se conserva para recuperar el trabajo aunque Android cierre la app
                getContext().getContentResolver().takePersistableUriPermission(root,
                    Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            } catch (SecurityException e) {
                android.util.Log.w("Adentro", "Sin permiso duradero", e);
            }
            new Thread(() -> {
                List<Uri> uris = new ArrayList<>();
                List<String> found = new ArrayList<>();
                try {
                    String id = DocumentsContract.getTreeDocumentId(root);
                    String name = id.substring(Math.max(id.lastIndexOf('/'), id.lastIndexOf(':')) + 1);
                    cancelled = false;
                    scanning(0, false);
                    walk(root, id, name.isEmpty() ? "Carpeta" : name, uris, found);
                } catch (Exception e) {
                    android.util.Log.e("Adentro", "No pude leer la carpeta", e);
                }
                if (cancelled) {
                    uris.clear();
                    found.clear();
                }
                scanning(uris.size(), true);
                getActivity().runOnUiThread(() -> {
                    paths.clear();
                    paths.addAll(found);
                    docs.clear();
                    for (Uri u : uris) { docs.add(u.toString()); picked.add(u.toString()); }
                    deliver(uris.toArray(new Uri[0]));
                });
            }).start();
        });

        take(getActivity().getIntent());
    }

    /* Lo llama MainActivity después de crear el puente: Capacitor pone su propio WebChromeClient
       en loadWebView(), después de cargar los plugins, y pisaría el nuestro si se pusiera en load(). */
    public void attach() {
        getBridge().getWebView().setWebChromeClient(new BridgeWebChromeClient(getBridge()) {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, WebChromeClient.FileChooserParams params) {
                String accept = String.join(",", params.getAcceptTypes());
                if (accept.contains("application/x-carpeta")) {
                    deliver(null);
                    waiting = callback;
                    tree.launch(new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE));
                    return true;
                }
                if (accept.contains("application/x-restaurar")) {
                    callback.onReceiveValue(restoring);
                    restoring = new Uri[0];
                    return true;
                }
                if (accept.contains("application/x-compartido")) {
                    callback.onReceiveValue(shared.toArray(new Uri[0]));
                    shared.clear();
                    return true;
                }
                return super.onShowFileChooser(view, callback, params);
            }
        });
    }

    private void deliver(Uri[] uris) {
        if (waiting != null) waiting.onReceiveValue(uris);
        waiting = null;
    }

    private void walk(Uri root, String id, String path, List<Uri> uris, List<String> found) {
        String[] columns = { Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE };
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(root, id);
        try (Cursor c = getContext().getContentResolver().query(children, columns, null, null, null)) {
            while (!cancelled && c != null && c.moveToNext() && uris.size() < LIMIT) {
                String name = c.getString(1);
                if (name == null || name.startsWith(".")) continue;
                if (Document.MIME_TYPE_DIR.equals(c.getString(2))) {
                    walk(root, c.getString(0), path + "/" + name, uris, found);
                } else {
                    uris.add(DocumentsContract.buildDocumentUriUsingTree(root, c.getString(0)));
                    found.add(path + "/" + name);
                    if (uris.size() % 50 == 0) scanning(uris.size(), false);
                }
            }
        } catch (Exception e) {
            android.util.Log.w("Adentro", "Subcarpeta ilegible: " + path, e);   // una carpeta protegida no anula el resto
        }
    }

    private void scanning(int total, boolean done) {
        notifyListeners("carpeta", new JSObject().put("total", total).put("done", done).put("full", total >= LIMIT));
    }

    @PluginMethod
    public void cancelScan(PluginCall call) {
        cancelled = true;
        call.resolve();
    }

    @SuppressWarnings("deprecation")
    private void take(Intent intent) {
        if (intent == null || (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        List<Uri> in = new ArrayList<>();
        if (Intent.ACTION_SEND.equals(intent.getAction())) {
            Uri one = intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if (one != null) in.add(one);
        } else if (Intent.ACTION_SEND_MULTIPLE.equals(intent.getAction())) {
            ArrayList<Uri> many = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (many != null) in.addAll(many);
        }
        // solo contenido de otras apps: nunca rutas que apunten a los datos propios
        in.removeIf(u -> !"content".equals(u.getScheme()) || String.valueOf(u.getAuthority()).startsWith(getContext().getPackageName()));
        if (in.isEmpty()) return;
        shared.clear();
        shared.addAll(in);
        intent.setAction(null);
        notifyListeners("compartido", count(), true);
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        take(intent);
    }

    private JSObject count() {
        return new JSObject().put("total", shared.size());
    }

    @PluginMethod
    public void paths(PluginCall call) {
        JSArray refs = new JSArray();
        for (String s : docs) {
            Uri u = Uri.parse(s);
            refs.put(new JSObject().put("uri", s).put("provider", u.getAuthority()).put("doc", DocumentsContract.getDocumentId(u)));
        }
        call.resolve(new JSObject().put("paths", new JSArray(paths)).put("refs", refs));
    }

    /* Vuelve a abrir, sin copiarlos, los archivos que siguen iguales y con permiso. */
    @PluginMethod
    public void restore(PluginCall call) {
        JSArray files = call.getArray("files");
        new Thread(() -> {
            List<Uri> ok = new ArrayList<>();
            JSArray found = new JSArray();
            for (int i = 0; files != null && i < files.length(); i++) {
                try {
                    org.json.JSONObject f = files.getJSONObject(i);
                    Uri u = Uri.parse(f.getString("uri"));
                    if (!"content".equals(u.getScheme()) || !same(u, f.getString("name"), f.getLong("size"))) continue;
                    ok.add(u);
                    picked.add(u.toString());
                    found.put(new JSObject().put("uri", u.toString()).put("path", f.optString("path"))
                        .put("provider", u.getAuthority()).put("doc", DocumentsContract.getDocumentId(u)));
                } catch (Exception e) {
                    android.util.Log.w("Adentro", "No pude recuperar un archivo", e);
                }
            }
            restoring = ok.toArray(new Uri[0]);
            call.resolve(new JSObject().put("found", found));
        }).start();
    }

    /* Borra de verdad, y solo si el archivo y la copia que se conserva siguen siendo los que se vieron. */
    @PluginMethod
    public void remove(PluginCall call) {
        String uri = call.getString("uri"), keep = call.getString("keepUri");
        if (uri == null || keep == null || uri.equals(keep) || !picked.contains(uri) || !picked.contains(keep)) {
            call.reject("Vuelve a elegir la carpeta");
            return;
        }
        new Thread(() -> {
            try {
                if (!same(Uri.parse(keep), call.getString("keepName"), call.getData().optLong("keepSize", -1))) {
                    call.reject("La copia que se conservaba cambió o ya no está");
                } else if (!same(Uri.parse(uri), call.getString("name"), call.getData().optLong("size", -1))) {
                    call.reject("El archivo cambió o ya no está");
                } else if (!DocumentsContract.deleteDocument(getContext().getContentResolver(), Uri.parse(uri))) {
                    call.reject("Android no permitió borrarlo");
                } else {
                    picked.remove(uri);
                    call.resolve();
                }
            } catch (Exception e) {
                call.reject("Android no permitió borrarlo");
            }
        }).start();
    }

    private boolean same(Uri uri, String name, long size) {
        String[] columns = { Document.COLUMN_DISPLAY_NAME, Document.COLUMN_SIZE };
        try (Cursor c = getContext().getContentResolver().query(uri, columns, null, null, null)) {
            return c != null && c.moveToFirst() && c.getString(0).equals(name) && c.getLong(1) == size;
        }
    }

    @PluginMethod
    public void pending(PluginCall call) {
        call.resolve(count());
    }

    @PluginMethod
    public void keepAwake(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        getActivity().runOnUiThread(() -> {
            if (on) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            call.resolve();
        });
    }
}
