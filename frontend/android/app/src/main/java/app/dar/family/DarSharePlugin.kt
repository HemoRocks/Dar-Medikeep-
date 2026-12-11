package app.dar.family

import android.content.ContentValues
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.util.Base64
import androidx.core.content.FileProvider
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.File

/**
 * Files another app shares to Dar (lab report PDFs, Apple/Samsung Health
 * exports). They are copied into the app's cache, and the web app reads them
 * through the local server (Capacitor.convertFileSrc) and opens the same
 * import page the web share target uses.
 *
 * The other way round, save() and send() let the web app hand a file it made
 * (the doctor visit PDF) to Android: the WebView ignores blob downloads.
 */
@CapacitorPlugin(name = "DarShare")
class DarSharePlugin : Plugin() {
    private var pending: Intent? = null

    override fun load() {
        pending = activity.intent?.takeIf { isShare(it) }
    }

    override fun handleOnNewIntent(intent: Intent) {
        super.handleOnNewIntent(intent)
        if (isShare(intent)) {
            pending = intent
            notifyListeners("shared", JSObject(), true)
        }
    }

    private fun isShare(intent: Intent) =
        intent.action == Intent.ACTION_SEND || intent.action == Intent.ACTION_SEND_MULTIPLE

    @Suppress("DEPRECATION")
    private fun uris(intent: Intent): List<Uri> {
        if (intent.action == Intent.ACTION_SEND_MULTIPLE) {
            val list: ArrayList<Uri>? = if (Build.VERSION.SDK_INT >= 33)
                intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)
            else intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM)
            return list ?: emptyList()
        }
        val one: Uri? = if (Build.VERSION.SDK_INT >= 33)
            intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
        else intent.getParcelableExtra(Intent.EXTRA_STREAM)
        return listOfNotNull(one)
    }

    private fun nameOf(uri: Uri, n: Int): String {
        context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
            if (c.moveToFirst()) c.getString(0)?.let { return it }
        }
        return uri.lastPathSegment?.substringAfterLast('/') ?: "file-$n"
    }

    /** Hands over what was shared since the last call, once. */
    @PluginMethod
    fun take(call: PluginCall) {
        val intent = pending
        pending = null
        val out = JSArray()
        if (intent != null) {
            val folder = File(context.cacheDir, "shared").apply { deleteRecursively(); mkdirs() }
            uris(intent).forEachIndexed { i, uri ->
                try {
                    val name = nameOf(uri, i + 1).replace(Regex("[\\\\/:*?\"<>|]"), "_")
                    val target = File(folder, "${i + 1}-$name")
                    context.contentResolver.openInputStream(uri)?.use { input ->
                        target.outputStream().use { input.copyTo(it) }
                    }
                    out.put(JSObject().apply {
                        put("path", target.absolutePath)
                        put("name", name)
                        put("type", context.contentResolver.getType(uri) ?: "application/octet-stream")
                    })
                } catch (e: Exception) {
                    // a file that can't be read is left out; the page lets them pick it
                    android.util.Log.w("DarShare", "Could not read a shared file", e)
                }
            }
        }
        call.resolve(JSObject().apply {
            put("files", out)
            put("shared", intent != null)
        })
    }

    private fun safeName(name: String) =
        name.replace(Regex("[\\\\/:*?\"<>|]"), "_").ifBlank { "dar-file" }

    /** Writes base64 `data` to the app's cache as `name`; the copy send() shares. */
    private fun cacheCopy(call: PluginCall): File? {
        val data = call.getString("data") ?: return null.also { call.reject("No data") }
        val name = safeName(call.getString("name") ?: "dar-file")
        val folder = File(context.cacheDir, "outgoing").apply { deleteRecursively(); mkdirs() }
        return File(folder, name).apply { writeBytes(Base64.decode(data, Base64.DEFAULT)) }
    }

    /**
     * Saves a file the app made into Downloads (Android 10+) or the app's own
     * documents folder (older phones, where Downloads needs a storage permission).
     * Resolves { saved, where: "downloads" | "app" }.
     */
    @PluginMethod
    fun save(call: PluginCall) {
        try {
            val file = cacheCopy(call) ?: return
            val type = call.getString("type") ?: "application/octet-stream"
            if (Build.VERSION.SDK_INT >= 29) {
                val values = ContentValues().apply {
                    put(MediaStore.Downloads.DISPLAY_NAME, file.name)
                    put(MediaStore.Downloads.MIME_TYPE, type)
                    put(MediaStore.Downloads.IS_PENDING, 1)
                }
                val resolver = context.contentResolver
                val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                    ?: return call.reject("Could not save")
                resolver.openOutputStream(uri)?.use { out -> file.inputStream().use { it.copyTo(out) } }
                values.clear()
                values.put(MediaStore.Downloads.IS_PENDING, 0)
                resolver.update(uri, values, null, null)
                call.resolve(JSObject().apply { put("saved", true); put("where", "downloads") })
            } else {
                val dir = context.getExternalFilesDir(Environment.DIRECTORY_DOCUMENTS) ?: context.filesDir
                file.copyTo(File(dir, file.name), overwrite = true)
                call.resolve(JSObject().apply { put("saved", true); put("where", "app") })
            }
        } catch (e: Exception) {
            android.util.Log.w("DarShare", "Could not save a file", e)
            call.reject("Could not save", e)
        }
    }

    /** Opens Android's share sheet for a file the app made. */
    @PluginMethod
    fun send(call: PluginCall) {
        try {
            val file = cacheCopy(call) ?: return
            val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
            val intent = Intent(Intent.ACTION_SEND).apply {
                type = call.getString("type") ?: "application/octet-stream"
                putExtra(Intent.EXTRA_STREAM, uri)
                call.getString("title")?.let { putExtra(Intent.EXTRA_SUBJECT, it) }
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            activity.startActivity(Intent.createChooser(intent, call.getString("title")))
            call.resolve()
        } catch (e: Exception) {
            android.util.Log.w("DarShare", "Could not share a file", e)
            call.reject("Could not share", e)
        }
    }
}
