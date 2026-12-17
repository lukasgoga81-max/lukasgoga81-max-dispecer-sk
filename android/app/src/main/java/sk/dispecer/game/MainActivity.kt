package sk.dispecer.game

import android.Manifest
import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.pm.PackageManager
import android.os.Build
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebViewAssetLoader
import org.json.JSONObject
import kotlin.concurrent.thread

/**
 * Hra beží lokálne cez WebViewAssetLoader (https://appassets.androidplatform.net):
 * /assets/game/… je hra pribalená v APK, /upd/… je nainštalovaná aktualizácia.
 * Postup sa ukladá do súborov aplikácie, aktualizácie sa overujú podpisom.
 */
class MainActivity : ComponentActivity() {

    private lateinit var webView: WebView
    private lateinit var files: GameFiles

    private data class BackupExport(val callback: String, val data: String)
    private var pendingBackup: BackupExport? = null
    private val createBackup = registerForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { uri ->
        val backup = pendingBackup ?: return@registerForActivityResult
        if (uri == null) {
            pendingBackup = null
            reply(backup.callback, JSONObject().put("cancelled", true))
        } else {
            thread {
                val result = try {
                    val stream = contentResolver.openOutputStream(uri, "wt")
                        ?: throw java.io.IOException("Dokument sa nedá otvoriť")
                    stream.use { it.write(backup.data.toByteArray(Charsets.UTF_8)) }
                    JSONObject().put("saved", true)
                } catch (_: Exception) {
                    JSONObject().put("error", "Zálohu sa nepodarilo zapísať. Skontrolujte voľné miesto a skúste znova.")
                }
                runOnUiThread {
                    pendingBackup = null
                    if (!isDestroyed) reply(backup.callback, result)
                }
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        files = GameFiles(this)
        val (_, updDir) = files.active()

        val builder = WebViewAssetLoader.Builder().addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
        if (updDir != null) builder.addPathHandler("/upd/", WebViewAssetLoader.InternalStoragePathHandler(this, updDir))
        val assetLoader = builder.build()

        webView = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#0b1020"))
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.mediaPlaybackRequiresUserGesture = true
            settings.userAgentString = settings.userAgentString + " DispecerSK-Android"
            addJavascriptInterface(Bridge(), "DSKAndroid")
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                    assetLoader.shouldInterceptRequest(request.url)

                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    val url = request.url
                    if (url.host == HOST) return false
                    if (url.scheme == "https") runCatching { startActivity(Intent(Intent.ACTION_VIEW, url)) }
                    return true
                }
            }
        }
        setContentView(webView)

        ViewCompat.setOnApplyWindowInsetsListener(webView) { v, insets ->
            val cut = insets.getInsets(WindowInsetsCompat.Type.displayCutout())
            v.setPadding(cut.left, cut.top, cut.right, cut.bottom)
            WindowInsetsCompat.CONSUMED
        }
        hideSystemBars()

        webView.loadUrl(if (updDir != null) "https://$HOST/upd/index.html" else "https://$HOST/assets/game/index.html")

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) webView.goBack() else finish()
            }
        })
    }

    /** Most pre hru (JavaScript): ukladanie, aktualizácie, informácie o verzii. */
    inner class Bridge {
        @JavascriptInterface fun info(): String = JSONObject()
            .put("platform", "android").put("channel", "github")
            .put("shell", BuildConfig.SHELL_VERSION).put("game", files.active().first).toString()
        @JavascriptInterface fun storeGet(k: String): String? = files.storeGet(k)
        @JavascriptInterface fun storeSet(k: String, v: String): Boolean = files.storeSet(k, v)
        @JavascriptInterface fun storeDel(k: String): Boolean = files.storeDel(k)
        @JavascriptInterface fun exportSave(cb: String, filename: String, data: String) {
            runOnUiThread {
                if (pendingBackup != null) {
                    reply(cb, JSONObject().put("error", "Ukladanie zálohy už prebieha."))
                    return@runOnUiThread
                }
                val name = filename.replace(Regex("[^A-Za-z0-9._-]"), "-").take(150)
                pendingBackup = BackupExport(cb, data)
                try {
                    createBackup.launch(name.ifBlank { "Dispecer-SK-zaloha.json" })
                } catch (_: Exception) {
                    pendingBackup = null
                    reply(cb, JSONObject().put("error", "Výber miesta uloženia sa nepodarilo otvoriť."))
                }
            }
        }
        @JavascriptInterface fun updateCheck(cb: String) {
            thread {
                val res = try {
                    val m = JSONObject(files.fetchText("https://github.com/${BuildConfig.UPDATE_REPO}/releases/latest/download/latest.json?t=" + System.currentTimeMillis()))
                    val cur = files.active().first
                    JSONObject().put("available", GameFiles.cmp(m.getString("version"), cur) > 0)
                        .put("needsInstaller", GameFiles.cmp(BuildConfig.SHELL_VERSION, m.getString("minShell")) < 0)
                        .put("current", cur).put("manifest", m)
                        .put("releaseUrl", "https://github.com/${BuildConfig.UPDATE_REPO}/releases/latest")
                } catch (e: Exception) { JSONObject().put("error", e.message ?: "Chyba pripojenia") }
                reply(cb, res)
            }
        }
        @JavascriptInterface fun updateInstall(cb: String, version: String, file: String) {
            thread {
                val res = try {
                    val bytes = files.fetchBytes("https://github.com/${BuildConfig.UPDATE_REPO}/releases/download/v$version/" + Uri.encode(file)) { p ->
                        runOnUiThread { webView.evaluateJavascript("window.__dskProgress && window.__dskProgress($p)", null) }
                    }
                    JSONObject().put("version", files.install(bytes))
                } catch (e: GameFiles.NeedsInstaller) { JSONObject().put("error", e.message).put("needsInstaller", true)
                } catch (e: Exception) { JSONObject().put("error", e.message ?: "Chyba") }
                reply(cb, res)
            }
        }
        @JavascriptInterface fun reload() { runOnUiThread { recreate() } }
        @JavascriptInterface fun openUrl(url: String) {
            if (url.startsWith("https://github.com/")) runOnUiThread { runCatching { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) } }
        }
        @JavascriptInterface fun quit() { runOnUiThread { finish() } }
        @JavascriptInterface fun notifyAllowed(): Boolean =
            Build.VERSION.SDK_INT < 33 || checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        @JavascriptInterface fun requestNotify() {
            if (Build.VERSION.SDK_INT >= 33) runOnUiThread { requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 7) }
        }
        @JavascriptInterface fun notify(title: String, body: String) {
            if (!notifyAllowed()) return
            val nm = getSystemService(NotificationManager::class.java) ?: return
            if (nm.getNotificationChannel("hra") == null)
                nm.createNotificationChannel(NotificationChannel("hra", "Dispečer SK – udalosti v hre", NotificationManager.IMPORTANCE_DEFAULT))
            val open = PendingIntent.getActivity(this@MainActivity, 0,
                Intent(this@MainActivity, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            val n = Notification.Builder(this@MainActivity, "hra")
                .setSmallIcon(R.mipmap.ic_launcher).setContentTitle(title).setContentText(body)
                .setStyle(Notification.BigTextStyle().bigText(body)).setAutoCancel(true).setContentIntent(open).build()
            nm.notify((System.currentTimeMillis() % 100000).toInt(), n)
        }
    }

    private fun reply(cb: String, json: JSONObject) {
        val safeCb = cb.replace(Regex("[^A-Za-z0-9_]"), "")
        runOnUiThread { webView.evaluateJavascript("window.__dskCb && window.__dskCb('$safeCb', ${JSONObject.quote(json.toString())})", null) }
    }

    private fun hideSystemBars() {
        val c = WindowInsetsControllerCompat(window, window.decorView)
        c.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        c.hide(WindowInsetsCompat.Type.systemBars())
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) hideSystemBars()
    }

    override fun onPause() { webView.onPause(); super.onPause() }
    override fun onResume() { super.onResume(); webView.onResume() }
    override fun onDestroy() { webView.destroy(); super.onDestroy() }

    companion object { private const val HOST = "appassets.androidplatform.net" }
}
