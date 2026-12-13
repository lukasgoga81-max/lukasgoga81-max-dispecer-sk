package sk.dispecer.game

import android.content.Context
import android.util.AtomicFile
import android.util.Base64
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.KeyFactory
import java.security.MessageDigest
import java.security.Signature
import java.security.spec.X509EncodedKeySpec

/** Verzie, podpísané aktualizácie hry a ukladanie postupu do súborov. */
class GameFiles(private val ctx: Context) {

    val gameRoot = File(ctx.filesDir, "game")
    private val saveDir = File(ctx.filesDir, "saves")

    val bundledVersion: String by lazy {
        try {
            JSONObject(ctx.assets.open("game/version.json").bufferedReader().readText()).getString("version")
        } catch (e: Exception) { "0.0.0" }
    }

    /** Aktívna verzia: nainštalovaná aktualizácia, ak je novšia ako pribalená hra a program ju podporuje. */
    fun active(): Pair<String, File?> {
        try {
            val cur = JSONObject(File(gameRoot, "current.json").readText())
            val v = cur.getString("version")
            val dir = File(gameRoot, v)
            if (cmp(v, bundledVersion) > 0 && cmp(BuildConfig.SHELL_VERSION, cur.getString("minShell")) >= 0 && File(dir, "index.html").exists()) return v to dir
        } catch (_: Exception) { }
        return bundledVersion to null
    }

    // ---------- ukladanie ----------
    private fun keyFile(k: String): File {
        require(Regex("^[A-Za-z0-9._-]{1,80}$").matches(k)) { "bad key" }
        return File(saveDir, "$k.json")
    }
    fun storeGet(k: String): String? = try {
        val f = AtomicFile(keyFile(k)); if (f.baseFile.exists()) String(f.readFully(), Charsets.UTF_8) else null
    } catch (_: Exception) { null }
    fun storeSet(k: String, v: String): Boolean = try {
        saveDir.mkdirs()
        val f = AtomicFile(keyFile(k)); val out = f.startWrite()
        try { out.write(v.toByteArray(Charsets.UTF_8)); f.finishWrite(out) } catch (e: Exception) { f.failWrite(out); throw e }
        true
    } catch (_: Exception) { false }
    fun storeDel(k: String): Boolean = try { AtomicFile(keyFile(k)).delete(); true } catch (_: Exception) { false }

    // ---------- aktualizácie ----------
    fun fetchText(url: String): String {
        val c = open(url); try {
            if (c.responseCode != 200) throw RuntimeException("Server aktualizácií nie je dostupný (${c.responseCode}).")
            return c.inputStream.bufferedReader().readText()
        } finally { c.disconnect() }
    }
    fun fetchBytes(url: String, progress: (Double) -> Unit): ByteArray {
        val c = open(url); try {
            if (c.responseCode != 200) throw RuntimeException("Aktualizáciu sa nepodarilo stiahnuť (${c.responseCode}).")
            val total = c.contentLengthLong; val out = java.io.ByteArrayOutputStream(); val buf = ByteArray(16384); var got = 0L
            c.inputStream.use { ins -> while (true) { val n = ins.read(buf); if (n < 0) break; out.write(buf, 0, n); got += n; if (total > 0) progress(got.toDouble() / total) } }
            return out.toByteArray()
        } finally { c.disconnect() }
    }
    private fun open(url: String): HttpURLConnection {
        val c = URL(url).openConnection() as HttpURLConnection
        c.connectTimeout = 12000; c.readTimeout = 60000; c.instanceFollowRedirects = true
        c.setRequestProperty("User-Agent", "DispecerSK-Android/" + BuildConfig.SHELL_VERSION)
        return c
    }

    /** Overí podpis a nainštaluje balík. Vráti verziu. */
    fun install(buf: ByteArray): String {
        val nl = buf.indexOf(10.toByte())
        if (nl < 0 || nl > 4096) throw RuntimeException("Súbor nie je aktualizácia Dispečer SK.")
        val h = JSONObject(String(buf, 0, nl, Charsets.UTF_8))
        if (h.getString("format") != "dsk-update-1") throw RuntimeException("Nepodporovaný formát aktualizácie.")
        val payload = buf.copyOfRange(nl + 1, buf.size)
        if (payload.size.toLong() != h.getLong("size")) throw RuntimeException("Súbor aktualizácie je neúplný.")
        val sha = MessageDigest.getInstance("SHA-256").digest(payload).joinToString("") { "%02x".format(it) }
        if (sha != h.getString("sha256")) throw RuntimeException("Kontrolný súčet nesedí – súbor je poškodený.")
        val version = h.getString("version"); val minShell = h.getString("minShell")
        val msg = "dsk-update-1\n$version\n$minShell\n$sha".toByteArray(Charsets.UTF_8)
        val key = KeyFactory.getInstance("EC").generatePublic(X509EncodedKeySpec(Base64.decode(PUBLIC_KEY, Base64.DEFAULT)))
        val s = Signature.getInstance("SHA256withECDSA"); s.initVerify(key); s.update(msg)
        if (!s.verify(Base64.decode(h.getString("sig"), Base64.DEFAULT))) throw RuntimeException("Podpis aktualizácie je neplatný. Inštalácia bola zastavená.")
        if (cmp(BuildConfig.SHELL_VERSION, minShell) < 0) throw NeedsInstaller("Verzia $version potrebuje novú aplikáciu (APK $minShell alebo novšiu).")
        val prev = active().first
        if (cmp(version, prev) <= 0) throw RuntimeException("Verzia $version už je nainštalovaná alebo je staršia.")
        val files = JSONObject(String(payload, Charsets.UTF_8)).getJSONObject("files")
        val target = File(gameRoot, version); val tmp = File(gameRoot, "$version.tmp")
        tmp.deleteRecursively()
        val canonRoot = tmp.canonicalPath + File.separator
        for (rel in files.keys()) {
            val f = File(tmp, rel)
            if (!f.canonicalPath.startsWith(canonRoot)) throw RuntimeException("Neplatná cesta v balíku.")
            f.parentFile?.mkdirs(); f.writeBytes(Base64.decode(files.getString(rel), Base64.DEFAULT))
        }
        if (!File(tmp, "index.html").exists()) throw RuntimeException("Balík neobsahuje hru.")
        target.deleteRecursively()
        if (!tmp.renameTo(target)) throw RuntimeException("Aktualizáciu sa nepodarilo uložiť.")
        File(gameRoot, "current.json").writeText(JSONObject().put("version", version).put("minShell", minShell).put("previous", prev).toString())
        gameRoot.listFiles()?.forEach { if (it.name != "current.json" && it.name != version && it.name != prev) it.deleteRecursively() }
        return version
    }

    class NeedsInstaller(msg: String) : RuntimeException(msg)

    companion object {
        const val PUBLIC_KEY = "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEiGxGP3c/gPd282X73HNL0lpLrAZ0tRmfqCDEKec4uCn8eEc+L+p2L1F4pDsdyg7mDCL4tgze6fERzFG/UXWzkw=="
        fun cmp(a: String, b: String): Int {
            val x = a.split(".").map { it.toIntOrNull() ?: 0 }; val y = b.split(".").map { it.toIntOrNull() ?: 0 }
            for (i in 0 until 3) { val d = x.getOrElse(i) { 0 } - y.getOrElse(i) { 0 }; if (d != 0) return if (d > 0) 1 else -1 }
            return 0
        }
    }
}
